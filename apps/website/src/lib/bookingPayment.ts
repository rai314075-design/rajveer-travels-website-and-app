import { prisma } from "@/lib/prisma";
import { signTicketQr } from "@/lib/ticket";
import { sendBookingCreatedAlerts, sendPassengerTickets } from "@/lib/adminNotifications";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { invalidateSeatCache, releaseSeatLocks, seatLockKey } from "@/lib/redis";
import { nanoid } from "nanoid";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { logRedactedError } from "@rajveer/shared";

export class PaymentConfirmationError extends Error {
  readonly refundRequired: boolean;
  constructor(message: string, options?: { refundRequired?: boolean }) {
    super(message);
    this.refundRequired = Boolean(options?.refundRequired);
  }
}
export class DuplicatePaymentConfirmationError extends PaymentConfirmationError {
  constructor(message: string) {
    super(message, { refundRequired: true });
  }
}

/** Release the booking hold when gateway order creation cannot be completed. */
export async function failPendingBookingPaymentStart(bookingId: string, description: string) {
  const failed = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, tripId: true, userId: true, status: true, paymentStatus: true },
    });
    if (!booking || booking.status !== "PENDING" || booking.paymentStatus !== "UNPAID") return null;

    const updated = await tx.booking.updateMany({
      where: { id: bookingId, status: "PENDING", paymentStatus: "UNPAID" },
      data: { status: "FAILED", paymentStatus: "FAILED", holdExpiresAt: null },
    });
    if (updated.count !== 1) return null;

    const holds = await tx.seatReservation.findMany({
      where: { bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      select: { scheduleId: true, seatTemplateId: true },
    });
    await tx.seatReservation.updateMany({
      where: { bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
    });
    await tx.seat.updateMany({ where: { bookingId, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
    await tx.payment.updateMany({
      where: { bookingId, status: "CREATED" },
      data: { status: "FAILED", failureCode: "PAYMENT_ORDER_CREATION_FAILED", failureDescription: "Payment could not be started." },
    });
    await tx.bookingAuditLog.create({
      data: { bookingId, userId: booking.userId, action: "PAYMENT_FAILED", metadata: { reason: "PAYMENT_ORDER_CREATION_FAILED", description } },
    });
    return { ...booking, holds };
  }, { isolationLevel: "Serializable" });

  if (!failed) return false;
  const keys = failed.holds.map((hold) => seatLockKey(hold.scheduleId, hold.seatTemplateId));
  if (keys.length) await releaseSeatLocks(keys, failed.userId);
  await invalidateSeatCache(failed.tripId);
  await publishBookingEvent(failed.tripId, "seat_released", {
    tripId: failed.tripId,
    seatTemplateIds: failed.holds.map((hold) => hold.seatTemplateId),
  });
  await publishBookingEvent(failed.tripId, "payment_failed", { bookingId: failed.id, code: "PAYMENT_ORDER_CREATION_FAILED" });
  return true;
}

export async function expireBookingHold(bookingId: string) {
  const now = new Date();
  const expired = await prisma.$transaction(async (tx) => {
    const updated = await tx.booking.updateMany({
      where: {
        id: bookingId,
        status: "PENDING",
        paymentStatus: "UNPAID",
        holdExpiresAt: { lte: now },
      },
      data: { status: "EXPIRED", holdExpiresAt: null },
    });
    if (updated.count !== 1) return null;

    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, tripId: true, userId: true },
    });
    if (!booking) return null;
    const holds = await tx.seatReservation.findMany({
      where: { bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      select: { scheduleId: true, seatTemplateId: true },
    });
    await tx.seatReservation.updateMany({
      where: { bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
    });
    await tx.seat.updateMany({
      where: { bookingId, status: "BOOKED" },
      data: { status: "AVAILABLE", bookingId: null },
    });
    await tx.payment.updateMany({
      where: { bookingId, status: "CREATED" },
      data: {
        status: "FAILED",
        failureCode: "SEAT_HOLD_EXPIRED",
        failureDescription: "The seat hold expired.",
      },
    });
    await tx.bookingAuditLog.create({
      data: { bookingId, action: "SEAT_HOLD_EXPIRED", metadata: { expiredAt: now.toISOString() } },
    });
    return { ...booking, holds };
  }, { isolationLevel: "Serializable" });

  if (!expired) return false;
  const keys = expired.holds.map((hold) => seatLockKey(hold.scheduleId, hold.seatTemplateId));
  if (keys.length) await releaseSeatLocks(keys, expired.userId);
  await invalidateSeatCache(expired.tripId);
  await publishBookingEvent(expired.tripId, "seat_released", {
    tripId: expired.tripId,
    seatTemplateIds: expired.holds.map((hold) => hold.seatTemplateId),
  });
  return true;
}

/** The single ACID transition used by both the verified callback and Razorpay webhooks. */
export async function confirmRazorpayPayment(input: {
  orderId: string;
  paymentId: string;
  signature?: string;
  amountPaise: number;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { razorpayOrderId: input.orderId },
      include: {
        booking: {
          include: {
            trip: {
              include: { bus: true, route: true, vehicle: { include: { seatTemplates: true } }, journeyState: true },
            },
          },
        },
      },
    });
    if (!payment) throw new PaymentConfirmationError("Payment order not found");
    if (payment.status === "PAID") {
      if (payment.razorpayPaymentId !== input.paymentId) throw new DuplicatePaymentConfirmationError("Order was paid with a different payment");
      if (!payment.booking.bookingCode || payment.booking.paymentStatus !== "PAID") {
        throw new PaymentConfirmationError("Paid booking is missing its confirmed ticket data");
      }
      return { bookingId: payment.bookingId, bookingCode: payment.booking.bookingCode, alreadyProcessed: true };
    }
    if (payment.status !== "CREATED") throw new PaymentConfirmationError("Payment is no longer payable");
    if (Math.round(Number(payment.amount) * 100) !== input.amountPaise) {
      throw new PaymentConfirmationError("Payment amount does not match the booking total");
    }

    const booking = payment.booking;
    const now = new Date();
    if (booking.status !== "PENDING" || booking.paymentStatus !== "UNPAID") throw new PaymentConfirmationError("Booking is not awaiting payment");
    if (booking.trip.departureTime <= now || booking.trip.journeyState?.status === "COMPLETED") throw new PaymentConfirmationError("Trip has ended; payment must be refunded", { refundRequired: true });
    if (!booking.holdExpiresAt || booking.holdExpiresAt <= now) throw new PaymentConfirmationError("Seat hold expired; payment must be refunded", { refundRequired: true });
    const hold = await tx.seatReservation.findMany({
      where: { scheduleId: booking.tripId, bookingId: booking.id, status: "PAYMENT_PENDING", lockedByUserId: booking.userId, lockedUntil: { gt: now } },
      select: { seatTemplateId: true },
    });
    if (hold.length === 0) throw new PaymentConfirmationError("Seat hold expired; payment must be refunded", { refundRequired: true });

    const seatNumbers = (booking.passengerInfo as { seatNumbers?: unknown }).seatNumbers;
    if (!Array.isArray(seatNumbers) || seatNumbers.some((seat) => typeof seat !== "string") || seatNumbers.length !== hold.length) {
      throw new PaymentConfirmationError("Booking seat data is invalid");
    }
    const seatNumberList = seatNumbers as string[];
    const seats = await tx.seat.findMany({ where: { tripId: booking.tripId, seatNumber: { in: seatNumberList } } });
    if (seats.length !== seatNumberList.length) throw new PaymentConfirmationError("One or more seats are no longer available");

    const bookingSeatRows = await tx.bookingSeat.findMany({ where: { bookingId: booking.id }, select: { seatNumber: true, fromKm: true, toKm: true } });
    for (const seat of bookingSeatRows.sort((a, b) => a.seatNumber.localeCompare(b.seatNumber))) {
      const fromKm = seat.fromKm === null ? 0 : Number(seat.fromKm);
      const toKm = seat.toKm === null ? 1_000_000_000 : Number(seat.toKm);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${booking.tripId}), hashtext(${seat.seatNumber}))`;
      if (!(await isSeatAvailable(booking.tripId, seat.seatNumber, fromKm, toKm, { db: tx, ignoreUserId: booking.userId, ignoreBookingId: booking.id, now }))) {
        throw new PaymentConfirmationError("Seat stretch conflict; payment must be refunded", { refundRequired: true });
      }
    }

    const claimed = await tx.seatReservation.updateMany({
      where: { scheduleId: booking.tripId, bookingId: booking.id, status: "PAYMENT_PENDING", lockedByUserId: booking.userId, lockedUntil: { gt: now } },
      data: { status: "BOOKED", lockedByUserId: null, lockedAt: null, lockedUntil: null },
    });
    if (claimed.count !== hold.length) throw new PaymentConfirmationError("Seat hold changed during payment confirmation");

    const bookingCode = nanoid(12);
    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: "CONFIRMED",
        paymentStatus: "PAID",
        bookingCode,
        ticketCode: bookingCode,
        paymentId: input.paymentId,
        gatewayOrderId: input.orderId,
        holdExpiresAt: null,
      },
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "PAID", razorpayPaymentId: input.paymentId, razorpaySignature: input.signature ?? null, failureCode: null, failureDescription: null },
    });
    const qrToken = await signTicketQr({
      bookingId: booking.id,
      tripId: booking.tripId,
      ticketCode: bookingCode,
      seatNumbers: seatNumberList,
      expiresAt: new Date(booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000),
    });
    await tx.ticket.upsert({
      where: { bookingId: booking.id },
      update: { pnr: bookingCode, qrToken, payload: { pnr: bookingCode, seatNumbers: seatNumberList } },
      create: {
        bookingId: booking.id,
        pnr: bookingCode,
        qrToken,
        payload: {
          userId: booking.userId,
          tripId: booking.tripId,
          seatNumbers: seatNumberList,
          departureTime: booking.trip.departureTime.toISOString(),
          busNumber: booking.trip.bus.busNumber,
          busOperator: booking.trip.bus.operator,
          source: booking.trip.route.source,
          destination: booking.trip.route.destination,
          boardingPoint: booking.trip.route.pickupPoint,
          droppingPoint: booking.trip.route.dropPoint,
          amount: Number(booking.totalAmount),
          currency: "INR",
        },
      },
    });
    await tx.bookingAuditLog.create({ data: { bookingId: booking.id, userId: booking.userId, action: "PAYMENT_CONFIRMED", metadata: { orderId: input.orderId, paymentId: input.paymentId } } });
    return { bookingId: booking.id, bookingCode, alreadyProcessed: false };
  }, { isolationLevel: "Serializable" });
  if (!result.alreadyProcessed) {
    try {
      const booking = await prisma.booking.findUnique({ where: { id: result.bookingId }, include: { user: true, priceBreakdown: { select: { seatNumber: true } }, seatReservations: { select: { seatTemplateId: true } }, trip: { include: { bus: true, route: true } } } });
      if (booking) {
        await releaseSeatLocks(booking.seatReservations.map((hold) => seatLockKey(booking.tripId, hold.seatTemplateId)), booking.userId);
        await invalidateSeatCache(booking.tripId);
        await publishBookingEvent(booking.tripId, "payment_success", { bookingId: booking.id });
        await publishBookingEvent(booking.tripId, "seat_booked", { bookingId: booking.id, seatTemplateIds: booking.seatReservations.map((hold) => hold.seatTemplateId) });
        await sendBookingCreatedAlerts({
          bookingId: booking.id,
          customerName: booking.user.name,
          customerEmail: booking.user.email,
          customerPhone: booking.user.phone,
          busNumber: booking.trip.bus.busNumber,
          busOwnerPhone: booking.trip.bus.ownerPhone,
          pickupPoint: booking.trip.route.pickupPoint,
          dropPoint: booking.trip.route.dropPoint,
          departureTime: booking.trip.departureTime,
          source: booking.trip.route.source,
          destination: booking.trip.route.destination,
        });
        const pickupSnapshot = booking.pickupSnapshot && typeof booking.pickupSnapshot === "object" ? booking.pickupSnapshot as { city?: string; name?: string } : null;
        const dropSnapshot = booking.dropSnapshot && typeof booking.dropSnapshot === "object" ? booking.dropSnapshot as { city?: string; name?: string } : null;
        await sendPassengerTickets({ bookingId: booking.id, bookingCode: result.bookingCode, accountEmail: booking.user.email, contactEmail: booking.contactEmail, passengers: booking.passengers, seats: booking.priceBreakdown, pickup: pickupSnapshot?.city || pickupSnapshot?.name || booking.trip.route.source, drop: dropSnapshot?.city || dropSnapshot?.name || booking.trip.route.destination, departureTime: booking.trip.departureTime });
        await connectMongo();
        await Notification.create({ userId: booking.userId, type: "BOOKING_CONFIRMED", message: `Your Rajveer Travels ticket ${result.bookingCode} is confirmed.` });
      }
    } catch (error) {
      // Delivery is best effort; the committed booking and ticket are durable.
      logRedactedError("Booking committed; confirmation notification delivery failed", error);
    }
  }
  return result;
}

export async function recordRazorpayFailure(input: { orderId: string; code?: string; description?: string }) {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { razorpayOrderId: input.orderId } });
    if (!payment || ["PAID", "REFUNDED", "FAILED"].includes(payment.status)) return null;
    await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: input.code ?? null, failureDescription: input.description ?? null } });
    await tx.booking.updateMany({
      where: { id: payment.bookingId, status: "PENDING", paymentStatus: "UNPAID" },
      data: { status: "FAILED", paymentStatus: "FAILED", holdExpiresAt: null },
    });
    const holds = await tx.seatReservation.findMany({
      where: { bookingId: payment.bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      select: { scheduleId: true, seatTemplateId: true, lockedByUserId: true },
    });
    await tx.seatReservation.updateMany({
      where: { bookingId: payment.bookingId, status: { in: ["LOCKED", "PAYMENT_PENDING"] } },
      data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
    });
    await tx.seat.updateMany({
      where: { bookingId: payment.bookingId, status: "BOOKED" },
      data: { status: "AVAILABLE", bookingId: null },
    });
    await tx.bookingAuditLog.create({ data: { bookingId: payment.bookingId, action: "PAYMENT_FAILED", metadata: { code: input.code ?? null } } });
    const booking = await tx.booking.findUnique({ where: { id: payment.bookingId }, select: { id: true, tripId: true, userId: true } });
    return booking ? { ...booking, holds } : null;
  }, { isolationLevel: "Serializable" });
  if (!result) return;
  const keys = result.holds.map((hold) => seatLockKey(hold.scheduleId, hold.seatTemplateId));
  if (keys.length) {
    await releaseSeatLocks(keys, result.userId);
    await publishBookingEvent(result.tripId, "seat_released", { tripId: result.tripId, seatTemplateIds: result.holds.map((hold) => hold.seatTemplateId) });
  }
  await invalidateSeatCache(result.tripId);
  await publishBookingEvent(result.tripId, "payment_failed", { bookingId: result.id, code: input.code ?? null });
}
