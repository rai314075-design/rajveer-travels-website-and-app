import { prisma } from "@/lib/prisma";
import { signTicketQr } from "@/lib/ticket";
import { sendBookingCreatedAlerts } from "@/lib/adminNotifications";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { releaseSeatLocks, seatLockKey } from "@/lib/redis";

export class PaymentConfirmationError extends Error {}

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
              include: { bus: true, route: true, vehicle: { include: { seatTemplates: true } } },
            },
          },
        },
      },
    });
    if (!payment) throw new PaymentConfirmationError("Payment order not found");
    if (payment.status === "PAID") {
      if (payment.razorpayPaymentId !== input.paymentId) throw new PaymentConfirmationError("Order was paid with a different payment");
      return { bookingId: payment.bookingId, alreadyProcessed: true };
    }
    if (payment.status === "REFUNDED") throw new PaymentConfirmationError("Payment has already been refunded");
    if (Math.round(Number(payment.amount) * 100) !== input.amountPaise) {
      throw new PaymentConfirmationError("Payment amount does not match the booking total");
    }

    const booking = payment.booking;
    const now = new Date();
    if (booking.status !== "PENDING") throw new PaymentConfirmationError("Booking is not awaiting payment");
    const hold = await tx.seatReservation.findMany({
      where: { scheduleId: booking.tripId, bookingId: booking.id, status: "PAYMENT_PENDING", lockedByUserId: booking.userId, lockedUntil: { gt: now } },
      select: { seatTemplateId: true },
    });
    if (hold.length === 0) throw new PaymentConfirmationError("Seat hold expired; payment must be refunded");

    const seatNumbers = (booking.passengerInfo as { seatNumbers?: unknown }).seatNumbers;
    if (!Array.isArray(seatNumbers) || seatNumbers.some((seat) => typeof seat !== "string") || seatNumbers.length !== hold.length) {
      throw new PaymentConfirmationError("Booking seat data is invalid");
    }
    const seatNumberList = seatNumbers as string[];
    const seats = await tx.seat.findMany({ where: { tripId: booking.tripId, seatNumber: { in: seatNumberList }, status: "AVAILABLE" } });
    if (seats.length !== seatNumberList.length) throw new PaymentConfirmationError("One or more seats are no longer available");

    const claimed = await tx.seatReservation.updateMany({
      where: { scheduleId: booking.tripId, bookingId: booking.id, status: "PAYMENT_PENDING", lockedByUserId: booking.userId, lockedUntil: { gt: now } },
      data: { status: "BOOKED", lockedByUserId: null, lockedAt: null, lockedUntil: null },
    });
    if (claimed.count !== hold.length) throw new PaymentConfirmationError("Seat hold changed during payment confirmation");
    const booked = await tx.seat.updateMany({
      where: { id: { in: seats.map((seat) => seat.id) }, status: "AVAILABLE", bookingId: null },
      data: { status: "BOOKED", bookingId: booking.id },
    });
    if (booked.count !== seats.length) throw new PaymentConfirmationError("Seat booking conflict; payment must be refunded");

    await tx.booking.update({ where: { id: booking.id }, data: { status: "CONFIRMED" } });
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "PAID", razorpayPaymentId: input.paymentId, razorpaySignature: input.signature ?? null, failureCode: null, failureDescription: null },
    });
    const qrToken = await signTicketQr({
      bookingId: booking.id,
      tripId: booking.tripId,
      ticketCode: booking.ticketCode,
      seatNumbers: seatNumberList,
      expiresAt: new Date(booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000),
    });
    await tx.ticket.upsert({
      where: { bookingId: booking.id },
      update: { qrToken, payload: { pnr: booking.ticketCode, seatNumbers: seatNumberList } },
      create: {
        bookingId: booking.id,
        pnr: booking.ticketCode,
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
    const totalSeats = booking.trip.vehicle?.seatTemplates.length ?? 0;
    if (totalSeats > 0) {
      const bookedCount = await tx.seat.count({ where: { tripId: booking.tripId, status: "BOOKED" } });
      if (bookedCount >= totalSeats && !booking.trip.bus.isSoldOut) {
        await tx.bus.update({ where: { id: booking.trip.busId }, data: { isSoldOut: true, soldOutAt: now } });
      }
    }
    return { bookingId: booking.id, alreadyProcessed: false };
  }, { isolationLevel: "Serializable" });
  if (!result.alreadyProcessed) {
    try {
      const booking = await prisma.booking.findUnique({ where: { id: result.bookingId }, include: { user: true, seatReservations: { select: { seatTemplateId: true } }, trip: { include: { bus: true, route: true } } } });
      if (booking) {
        await releaseSeatLocks(booking.seatReservations.map((hold) => seatLockKey(booking.tripId, hold.seatTemplateId)), booking.userId);
        await publishBookingEvent(booking.tripId, "payment_success", { bookingId: booking.id });
        await publishBookingEvent(booking.tripId, "seat_booked", { bookingId: booking.id, seatTemplateIds: booking.seatReservations.map((hold) => hold.seatTemplateId) });
        await sendBookingCreatedAlerts({
          bookingId: booking.id,
          customerName: booking.user.name,
          customerEmail: booking.user.email,
          customerPhone: booking.user.phone,
          busNumber: booking.trip.bus.busNumber,
          busOwnerPhone: booking.trip.bus.ownerPhone,
          pickupLocation: booking.trip.bus.pickupLocation,
          dropLocation: booking.trip.bus.dropLocation,
          departureTime: booking.trip.departureTime,
          source: booking.trip.route.source,
          destination: booking.trip.route.destination,
        });
        await connectMongo();
        await Notification.create({ userId: booking.userId, type: "BOOKING_CONFIRMED", message: `Your Rajveer Travels ticket ${booking.ticketCode} is confirmed.` });
      }
    } catch (error) {
      // Delivery is best effort; the committed booking and ticket are durable.
      console.error("Booking committed; confirmation notification delivery failed", error);
    }
  }
  return result;
}

export async function recordRazorpayFailure(input: { orderId: string; code?: string; description?: string }) {
  const changed = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { razorpayOrderId: input.orderId } });
    if (!payment || payment.status === "PAID" || payment.status === "REFUNDED") return false;
    const now = new Date();
    await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: input.code ?? null, failureDescription: input.description ?? null } });
    const expired = await tx.seatReservation.updateMany({
      where: { bookingId: payment.bookingId, status: "PAYMENT_PENDING", lockedUntil: { lte: now } },
      data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
    });
    if (expired.count > 0) {
      await tx.booking.updateMany({ where: { id: payment.bookingId, status: "PENDING" }, data: { status: "EXPIRED" } });
      await tx.bookingAuditLog.create({ data: { bookingId: payment.bookingId, action: "PAYMENT_FAILED_HOLD_EXPIRED", metadata: { code: input.code ?? null } } });
    } else {
      // Retry is allowed against the same order while the original two-minute hold remains valid.
      await tx.seatReservation.updateMany({ where: { bookingId: payment.bookingId, status: "PAYMENT_PENDING", lockedUntil: { gt: now } }, data: { status: "LOCKED" } });
      await tx.bookingAuditLog.create({ data: { bookingId: payment.bookingId, action: "PAYMENT_FAILED_RETRY_ALLOWED", metadata: { code: input.code ?? null } } });
    }
    return true;
  }, { isolationLevel: "Serializable" });
  if (!changed) return;
  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: input.orderId }, include: { booking: { include: { seatReservations: { select: { seatTemplateId: true } } } } } });
  if (payment) {
    const expired = payment.booking.status === "EXPIRED";
    await publishBookingEvent(payment.booking.tripId, "payment_failed", { bookingId: payment.bookingId, code: input.code ?? null });
    if (expired) await publishBookingEvent(payment.booking.tripId, "seat_released", { tripId: payment.booking.tripId, seatTemplateIds: payment.booking.seatReservations.map((hold) => hold.seatTemplateId) });
  }
}
