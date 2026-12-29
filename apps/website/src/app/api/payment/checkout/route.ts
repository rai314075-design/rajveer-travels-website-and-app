import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPaymentCheckoutToken, type PaymentCheckoutClaims } from "@/lib/paymentCheckoutToken";
import { confirmRazorpayPayment, PaymentConfirmationError } from "@/lib/bookingPayment";
import { fetchRazorpayPayment, getRazorpayKeyId, verifyRazorpaySignature } from "@/lib/razorpay";
import { invalidateSeatCache } from "@/lib/redis";
import { checkoutGetIpLimiter, checkoutGetUserLimiter, paymentConfirmLimiter, RateLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { logRedactedError } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { normalizeBusImageGallery } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to continue payment." }, { status: 401 });
  const token = req.nextUrl.searchParams.get("token") ?? "";
  let claims: PaymentCheckoutClaims;
  try {
    claims = await verifyPaymentCheckoutToken(token);
  } catch {
    return NextResponse.json({ error: "Payment checkout link expired. Return to the app and try again." }, { status: 401 });
  }
  if (session.id !== claims.userId) return NextResponse.json({ error: "This checkout belongs to another account." }, { status: 403 });

  try {
    const limited = await enforceUserAndIpRateLimits(claims.userId, checkoutGetUserLimiter, checkoutGetIpLimiter);
    if (limited) return limited;
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: claims.orderId }, include: { booking: { select: { userId: true, status: true, paymentStatus: true, holdExpiresAt: true, seatReservations: { select: { bookingId: true, lockedByUserId: true, lockedUntil: true, status: true } }, trip: { select: { bus: { select: { operator: true, busNumber: true, images: true, imageMetadata: true } }, route: { select: { source: true, destination: true } } } } } } } });
    if (!payment || payment.bookingId !== claims.bookingId || payment.booking.userId !== claims.userId || payment.status === "PAID") return NextResponse.json({ error: "Checkout is no longer available" }, { status: 409 });
    const now = new Date();
    const holdsAreLive = payment.booking.seatReservations.length > 0 && payment.booking.seatReservations.every((hold) =>
      hold.bookingId === claims.bookingId && hold.lockedByUserId === claims.userId && hold.lockedUntil && hold.lockedUntil > now && ["LOCKED", "PAYMENT_PENDING"].includes(hold.status)
    );
    if (payment.booking.status !== "PENDING" || payment.booking.paymentStatus !== "UNPAID" || !payment.booking.holdExpiresAt || payment.booking.holdExpiresAt <= now || !holdsAreLive) {
      return NextResponse.json({ error: "Your seat hold expired. Return to seat selection and choose the seats again." }, { status: 409 });
    }
    const { bus, route } = payment.booking.trip;
    const imageGallery = normalizeBusImageGallery(bus.images, bus.imageMetadata);
    return NextResponse.json({ keyId: getRazorpayKeyId(), orderId: claims.orderId, amount: Math.round(Number(payment.amount) * 100), currency: "INR", bookingId: claims.bookingId, bus: { operator: bus.operator, busNumber: bus.busNumber, route, photoUrl: imageGallery[0]?.url ?? null } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logRedactedError("Unable to load hosted checkout", error);
    return NextResponse.json({ error: "Payment checkout is temporarily unavailable" }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to continue payment." }, { status: 401 });
  const body = await req.json().catch(() => null) as { token?: unknown; razorpay_order_id?: unknown; razorpay_payment_id?: unknown; razorpay_signature?: unknown } | null;
  if (typeof body?.token !== "string" || typeof body.razorpay_order_id !== "string" || typeof body.razorpay_payment_id !== "string" || typeof body.razorpay_signature !== "string") {
    return NextResponse.json({ error: "Invalid payment response" }, { status: 400 });
  }
  try {
    const claims = await verifyPaymentCheckoutToken(body.token);
    if (session.id !== claims.userId) return NextResponse.json({ error: "This checkout belongs to another account." }, { status: 403 });
    const rate = await paymentConfirmLimiter.limit(claims.userId);
    if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
    if (claims.orderId !== body.razorpay_order_id || !verifyRazorpaySignature({ razorpayOrderId: body.razorpay_order_id, razorpayPaymentId: body.razorpay_payment_id, razorpaySignature: body.razorpay_signature })) {
      return NextResponse.json({ error: "Payment signature is invalid" }, { status: 400 });
    }
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: claims.orderId }, include: { booking: true } });
    if (!payment || payment.bookingId !== claims.bookingId || payment.booking.userId !== claims.userId) return NextResponse.json({ error: "Payment order not found" }, { status: 404 });
    const gatewayPayment = await fetchRazorpayPayment(body.razorpay_payment_id);
    if (gatewayPayment.order_id !== claims.orderId || gatewayPayment.currency !== "INR" || gatewayPayment.amount !== Math.round(Number(payment.amount) * 100) || gatewayPayment.status !== "captured") {
      return NextResponse.json({ error: "Payment is not captured for this booking" }, { status: 409 });
    }
    const result = await confirmRazorpayPayment({ orderId: claims.orderId, paymentId: body.razorpay_payment_id, signature: body.razorpay_signature, amountPaise: gatewayPayment.amount });
    await invalidateSeatCache(payment.booking.tripId);
    return NextResponse.json({ success: true, bookingId: result.bookingId, returnUri: claims.returnUri }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PaymentConfirmationError) return NextResponse.json({ error: error.message }, { status: 409 });
    logRedactedError("Hosted checkout verification failed", error);
    return NextResponse.json({ error: "Payment could not yet be verified" }, { status: 503 });
  }
}
