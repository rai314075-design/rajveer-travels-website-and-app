import { NextRequest, NextResponse } from "next/server";
import { VerifyPaymentRequestSchema } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { confirmRazorpayPayment, PaymentConfirmationError } from "@/lib/bookingPayment";
import { fetchRazorpayPayment, verifyRazorpaySignature } from "@/lib/razorpay";
import { invalidateSeatCache } from "@/lib/redis";
import { paymentConfirmLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

/** Client callback is only a verified fast path. The webhook remains authoritative. */
export async function POST(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to verify payment" }, { status: 401 });
  const rate = await paymentConfirmLimiter.limit(session.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  const parsed = VerifyPaymentRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid Razorpay response" }, { status: 400 });

  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature, bookingId } = parsed.data;
  if (!verifyRazorpaySignature({ razorpayOrderId: orderId, razorpayPaymentId: paymentId, razorpaySignature: signature })) {
    return NextResponse.json({ error: "Payment signature is invalid" }, { status: 400 });
  }
  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId }, include: { booking: true } });
  if (!payment || payment.bookingId !== bookingId || payment.booking.userId !== session.id) return NextResponse.json({ error: "Payment order not found" }, { status: 404 });
  try {
    const verified = await fetchRazorpayPayment(paymentId);
    if (verified.order_id !== orderId || verified.currency !== "INR" || verified.amount !== Math.round(Number(payment.amount) * 100) || verified.status !== "captured") {
      return NextResponse.json({ error: "Razorpay payment does not match this booking" }, { status: 409 });
    }
    const result = await confirmRazorpayPayment({ orderId, paymentId, signature, amountPaise: verified.amount });
    await invalidateSeatCache(payment.booking.tripId);
    return NextResponse.json({ verified: true, status: "PAID", success: true, bookingId: result.bookingId, alreadyProcessed: result.alreadyProcessed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PaymentConfirmationError) return NextResponse.json({ error: error.message, refundRequired: error.message.includes("expired") || error.message.includes("conflict") }, { status: 409 });
    logRedactedError("Unable to verify Razorpay payment", error);
    return NextResponse.json({ error: "Unable to verify payment. We will reconcile it automatically." }, { status: 503 });
  }
}
