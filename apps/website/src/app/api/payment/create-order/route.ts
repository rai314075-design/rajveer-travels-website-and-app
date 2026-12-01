import { NextRequest, NextResponse } from "next/server";
import {
  CreateBookingOrderRequestSchema,
  CreateOrderRequestSchema,
  CreateOrderResponseSchema,
  inrToPaise,
} from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { createRazorpayOrder, getRazorpayKeyId } from "@/lib/razorpay";
import { invalidateSeatCache, getRedis } from "@/lib/redis";
import { paymentLimiter, paymentUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isAllowedPaymentReturnUri, signPaymentCheckoutToken } from "@/lib/paymentCheckoutToken";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { publishBookingEvent } from "@/lib/bookingEvents";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to start payment" }, { status: 401 });
  const idempotencyKey = req.headers.get("Idempotency-Key")?.trim();
  const parsed = CreateBookingOrderRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "bookingId and a valid Idempotency-Key header are required." }, { status: 400 });
  }
  const { bookingId } = parsed.data;
  const origin = getRequestOrigin(req);
  const returnUri = parsed.data.returnUri;
  if (returnUri && !isAllowedPaymentReturnUri(returnUri)) return NextResponse.json({ error: "Invalid payment return URI" }, { status: 400 });
  const limit = await paymentLimiter.limit(bookingId);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const userLimit = await paymentUserHourlyLimiter.limit(session.id);
  if (!userLimit.success) return RateLimiter.createRateLimitResponse(userLimit);
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true, seatReservations: true },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (booking.userId !== session.id) return NextResponse.json({ error: "Booking does not belong to this user" }, { status: 403 });
  if (booking.status !== "PENDING") return NextResponse.json({ error: "Booking is not awaiting payment" }, { status: 409 });
  if (!booking.seatReservations.length || booking.seatReservations.some((hold) =>
    hold.bookingId !== booking.id || hold.lockedByUserId !== session.id || hold.lockedUntil === null || hold.lockedUntil <= new Date() || !["LOCKED", "PAYMENT_PENDING"].includes(hold.status)
  )) return NextResponse.json({ error: "Seat hold expired. Select the seats again." }, { status: 409 });

  const existing = booking.payment;
  if (existing?.status === "PAID") return NextResponse.json({ error: "Booking is already paid" }, { status: 409 });
  if (existing?.razorpayOrderId && !existing.razorpayOrderId.startsWith("pending:")) {
    const token = await signPaymentCheckoutToken({ bookingId, orderId: existing.razorpayOrderId, userId: session.id, returnUri: returnUri ?? new URL("/payment/complete", origin).toString() });
    const checkoutUrl = new URL("/payment/checkout", origin);
    checkoutUrl.searchParams.set("token", token);
    const responseBody = CreateOrderResponseSchema.parse({
      keyId: getRazorpayKeyId(),
      orderId: existing.razorpayOrderId,
      amount: inrToPaise(Number(existing.amount)),
      currency: "INR",
      bookingId,
      checkoutUrl: checkoutUrl.toString(),
    });
    return NextResponse.json(responseBody, { headers: { "Cache-Control": "no-store" } });
  }

  const redis = getRedis();
  const lockKey = `payment-order:${bookingId}`;
  const lockValue = `${session.id}:${idempotencyKey}`;
  if (redis && await redis.set(lockKey, lockValue, { nx: true, px: 20_000 }) !== "OK") {
    return NextResponse.json({ error: "Payment order creation is already in progress. Retry shortly." }, { status: 409 });
  }

  try {
    const now = new Date();
    const claimed = await prisma.seatReservation.updateMany({
      where: { bookingId, scheduleId: booking.tripId, status: { in: ["LOCKED", "PAYMENT_PENDING"] }, lockedByUserId: session.id, lockedUntil: { gt: now } },
      data: { status: "PAYMENT_PENDING" },
    });
    if (claimed.count !== booking.seatReservations.length) return NextResponse.json({ error: "Seat hold expired or changed. Select the seats again." }, { status: 409 });

    const orderRequest = CreateOrderRequestSchema.safeParse({
      amount: Number(booking.totalAmount),
      currency: "INR",
      receipt: `booking_${booking.id}`.slice(0, 40),
      notes: { bookingId, userId: session.id },
    });
    if (!orderRequest.success) return NextResponse.json({ error: "Invalid booking amount" }, { status: 400 });
    const amountPaise = inrToPaise(orderRequest.data.amount);
    if (amountPaise <= 0) return NextResponse.json({ error: "Invalid booking amount" }, { status: 400 });
    const order = await createRazorpayOrder({
      amount: amountPaise,
      currency: orderRequest.data.currency,
      receipt: orderRequest.data.receipt,
      notes: orderRequest.data.notes,
    });
    const payment = await prisma.payment.upsert({
      where: { bookingId },
      update: { razorpayOrderId: order.id, amount: booking.totalAmount, status: "CREATED", failureCode: null, failureDescription: null, idempotencyKey },
      create: { bookingId, razorpayOrderId: order.id, amount: booking.totalAmount, status: "CREATED", idempotencyKey },
    });
    await prisma.bookingAuditLog.create({ data: { bookingId, userId: session.id, action: "PAYMENT_ORDER_CREATED", metadata: { orderId: order.id, amountPaise } } });
    await invalidateSeatCache(booking.tripId);
    await publishBookingEvent(booking.tripId, "payment_started", { bookingId, orderId: order.id, seatTemplateIds: booking.seatReservations.map((hold) => hold.seatTemplateId) });
    const token = await signPaymentCheckoutToken({ bookingId, orderId: order.id, userId: session.id, returnUri: returnUri ?? new URL("/payment/complete", origin).toString() });
    const checkoutUrl = new URL("/payment/checkout", origin);
    checkoutUrl.searchParams.set("token", token);
    const responseBody = CreateOrderResponseSchema.parse({
      keyId: getRazorpayKeyId(),
      orderId: payment.razorpayOrderId,
      amount: order.amount,
      currency: order.currency,
      bookingId,
      checkoutUrl: checkoutUrl.toString(),
    });
    const response = NextResponse.json(responseBody, { headers: { "Cache-Control": "no-store" } });
    Object.entries(limit.headers).forEach(([key, value]) => response.headers.set(key, value));
    Object.entries(userLimit.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    console.error("Unable to create Razorpay order", error);
    return NextResponse.json({ error: "Unable to start payment. Your seat hold remains active until it expires." }, { status: 502 });
  } finally {
    if (redis) {
      await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end", [lockKey], [lockValue]);
    }
  }
}
