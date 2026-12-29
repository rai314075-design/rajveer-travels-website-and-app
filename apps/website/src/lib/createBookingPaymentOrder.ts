import {
  CreateOrderRequestSchema,
  CreateOrderResponseSchema,
  inrToPaise,
  logRedactedError,
  type CreateOrderResponse,
} from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { createRazorpayOrder, getRazorpayConfigurationError, getRazorpayKeyId, isRazorpayConfigured } from "@/lib/razorpay";
import { getRedis, invalidateSeatCache } from "@/lib/redis";
import { signPaymentCheckoutToken } from "@/lib/paymentCheckoutToken";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { getRequiredSecret } from "@/lib/secrets";

export class BookingPaymentOrderError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function createBookingPaymentOrder(input: {
  bookingId: string;
  userId: string;
  idempotencyKey: string;
  origin: string;
  returnUri?: string;
}): Promise<CreateOrderResponse> {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    include: { payment: true, seatReservations: true },
  });
  if (!booking) throw new BookingPaymentOrderError("Booking not found", 404);
  if (booking.userId !== input.userId) throw new BookingPaymentOrderError("Booking does not belong to this user", 403);
  if (booking.status !== "PENDING" || booking.paymentStatus !== "UNPAID") {
    throw new BookingPaymentOrderError("Booking is not awaiting payment", 409);
  }
  if (!isRazorpayConfigured()) {
    logRedactedError("Razorpay configuration check failed", new Error(getRazorpayConfigurationError() ?? "Payment configuration is invalid."));
    throw new BookingPaymentOrderError("Online payments are temporarily unavailable. Please try again later.", 503);
  }
  // Validate the checkout signing key before reserving the hold or creating a
  // Razorpay order, so a bad Render value cannot leave an orphan gateway order.
  getRequiredSecret("PAYMENT_CHECKOUT_SECRET");

  const now = new Date();
  if (!booking.holdExpiresAt || booking.holdExpiresAt <= now || !booking.seatReservations.length || booking.seatReservations.some((hold) =>
    hold.bookingId !== booking.id ||
    hold.lockedByUserId !== input.userId ||
    hold.lockedUntil === null ||
    hold.lockedUntil <= now ||
    !["LOCKED", "PAYMENT_PENDING"].includes(hold.status)
  )) {
    throw new BookingPaymentOrderError("Seat hold expired. Select the seats again.", 409);
  }

  const existing = booking.payment;
  if (existing?.status === "PAID") throw new BookingPaymentOrderError("Booking is already paid", 409);
  if (existing?.razorpayOrderId && !existing.razorpayOrderId.startsWith("pending:")) {
    const token = await signPaymentCheckoutToken({
      bookingId: input.bookingId,
      orderId: existing.razorpayOrderId,
      userId: input.userId,
      returnUri: input.returnUri ?? new URL("/payment/complete", input.origin).toString(),
    });
    const checkoutUrl = new URL("/payment/checkout", input.origin);
    checkoutUrl.searchParams.set("token", token);
    return CreateOrderResponseSchema.parse({
      keyId: getRazorpayKeyId(),
      orderId: existing.razorpayOrderId,
      amount: inrToPaise(Number(existing.amount)),
      currency: "INR",
      bookingId: input.bookingId,
      checkoutUrl: checkoutUrl.toString(),
    });
  }

  const redis = getRedis();
  const lockKey = `payment-order:${input.bookingId}`;
  const lockValue = `${input.userId}:${input.idempotencyKey}`;
  if (redis && await redis.set(lockKey, lockValue, { nx: true, px: 20_000 }) !== "OK") {
    throw new BookingPaymentOrderError("Payment order creation is already in progress. Retry shortly.", 409);
  }

  try {
    const claimed = await prisma.seatReservation.updateMany({
      where: {
        bookingId: input.bookingId,
        scheduleId: booking.tripId,
        status: { in: ["LOCKED", "PAYMENT_PENDING"] },
        lockedByUserId: input.userId,
        lockedUntil: { gt: now },
      },
      data: { status: "PAYMENT_PENDING" },
    });
    if (claimed.count !== booking.seatReservations.length) {
      throw new BookingPaymentOrderError("Seat hold expired or changed. Select the seats again.", 409);
    }

    const orderRequest = CreateOrderRequestSchema.safeParse({
      amount: Number(booking.totalAmount),
      currency: "INR",
      receipt: `booking_${booking.id}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40),
      notes: { bookingId: input.bookingId, userId: input.userId },
    });
    if (!orderRequest.success) throw new BookingPaymentOrderError("Invalid booking amount", 400);
    const amountPaise = inrToPaise(orderRequest.data.amount);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) {
      throw new BookingPaymentOrderError("Invalid booking amount", 400);
    }

    const order = await createRazorpayOrder({
      amount: amountPaise,
      currency: orderRequest.data.currency,
      receipt: orderRequest.data.receipt,
      notes: orderRequest.data.notes,
    });
    const payment = await prisma.payment.upsert({
      where: { bookingId: input.bookingId },
      update: {
        razorpayOrderId: order.id,
        amount: booking.totalAmount,
        status: "CREATED",
        failureCode: null,
        failureDescription: null,
        idempotencyKey: input.idempotencyKey,
      },
      create: {
        bookingId: input.bookingId,
        razorpayOrderId: order.id,
        amount: booking.totalAmount,
        status: "CREATED",
        idempotencyKey: input.idempotencyKey,
      },
    });
    await prisma.booking.update({
      where: { id: booking.id },
      data: { gatewayOrderId: order.id },
    });
    await prisma.bookingAuditLog.create({
      data: { bookingId: booking.id, userId: input.userId, action: "PAYMENT_ORDER_CREATED", metadata: { orderId: order.id, amountPaise } },
    });
    await invalidateSeatCache(booking.tripId);
    await publishBookingEvent(booking.tripId, "payment_started", {
      bookingId: booking.id,
      orderId: order.id,
      seatTemplateIds: booking.seatReservations.map((hold) => hold.seatTemplateId),
    });
    const token = await signPaymentCheckoutToken({
      bookingId: input.bookingId,
      orderId: order.id,
      userId: input.userId,
      returnUri: input.returnUri ?? new URL("/payment/complete", input.origin).toString(),
    });
    const checkoutUrl = new URL("/payment/checkout", input.origin);
    checkoutUrl.searchParams.set("token", token);
    return CreateOrderResponseSchema.parse({
      keyId: getRazorpayKeyId(),
      orderId: payment.razorpayOrderId,
      amount: order.amount,
      currency: order.currency,
      bookingId: input.bookingId,
      checkoutUrl: checkoutUrl.toString(),
    });
  } finally {
    if (redis) {
      await redis.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        [lockKey],
        [lockValue],
      ).catch((unlockError) => logRedactedError("Unable to release payment order Redis lock", unlockError));
    }
  }
}
