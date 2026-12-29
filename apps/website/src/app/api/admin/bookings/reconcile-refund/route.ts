import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";
import { fetchRazorpayRefund } from "@/lib/razorpay";
import { signTicketQr } from "@/lib/ticket";
import { invalidateSeatCache } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { createUserNotification } from "@/lib/userNotifications";
import { RateLimiter, refundReconcileLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";

export async function POST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const rate = await refundReconcileLimiter.limit(guard.user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  const parsed = z.object({ bookingId: z.string().min(1) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
  const booking = await prisma.booking.findFirst({
    where: { id: parsed.data.bookingId, ...ownedBookingWhere(guard.user) },
    include: { payment: true, refundRequest: true, seats: true, ticket: true, trip: { include: { vehicle: { include: { seatTemplates: true } } } } },
  });
  if (!booking || !booking.refundRequest || !booking.payment) return NextResponse.json({ error: "Cancellation request not found", code: "NOT_FOUND" }, { status: 404 });
  const refundRequest = booking.refundRequest;
  if (booking.status !== "REFUND_PROCESSING" || !booking.razorpayRefundId || !booking.payment.razorpayPaymentId) return NextResponse.json({ error: "No pending refund reconciliation exists", code: "NOT_RECONCILABLE" }, { status: 409 });
  let gatewayRefund;
  try { gatewayRefund = await fetchRazorpayRefund(booking.razorpayRefundId); }
  catch { return NextResponse.json({ error: "Could not verify the refund with Razorpay", code: "GATEWAY_UNAVAILABLE" }, { status: 502 }); }
  if (gatewayRefund.payment_id !== booking.payment.razorpayPaymentId || gatewayRefund.status === "failed") return NextResponse.json({ error: "The Razorpay refund does not match this booking or has failed", code: "REFUND_NOT_VALID" }, { status: 409 });
  const seats = Array.isArray(refundRequest.seatNumbers) ? refundRequest.seatNumbers.filter((seat): seat is string => typeof seat === "string") : booking.seats.map((seat) => seat.seatNumber);
  const seatTemplateIds = booking.trip.vehicle?.seatTemplates.filter((seat) => seats.includes(seat.seatNumber)).map((seat) => seat.id) ?? [];
  const finalized = await prisma.$transaction(async (tx) => {
    const released = await tx.seat.updateMany({ where: { bookingId: booking.id, seatNumber: { in: seats }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
    if (released.count !== seats.length) throw new Error("Cancellation seat state changed during reconciliation");
    await tx.bookingSeat.deleteMany({ where: { bookingId: booking.id, seatNumber: { in: seats } } });
    if (seatTemplateIds.length) await tx.seatReservation.updateMany({ where: { bookingId: booking.id, scheduleId: booking.tripId, seatTemplateId: { in: seatTemplateIds }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null, lockedByUserId: null, lockedAt: null, lockedUntil: null } });
    const remaining = await tx.seat.findMany({ where: { bookingId: booking.id, status: "BOOKED" }, select: { seatNumber: true } });
    const remainingNumbers = remaining.map((seat) => seat.seatNumber);
    const passengerInfo = booking.passengerInfo as { seatNumbers?: string[]; passengerDetails?: { seatNumber?: string }[] };
    const currentBooking = await tx.booking.findUnique({ where: { id: booking.id }, select: { refundStatus: true } });
    const currentPayment = await tx.payment.findUnique({ where: { id: booking.payment!.id }, select: { status: true } });
    await tx.booking.update({ where: { id: booking.id }, data: {
      status: remainingNumbers.length ? "CONFIRMED" : "CANCELLED", cancelledAt: remainingNumbers.length ? null : new Date(),
      refundStatus: currentBooking?.refundStatus === "REFUNDED" ? "REFUNDED" : "INITIATED", refundedAmount: refundRequest.amount,
      passengerInfo: { ...passengerInfo, seatNumbers: remainingNumbers, ...(passengerInfo.passengerDetails ? { passengerDetails: passengerInfo.passengerDetails.filter((passenger) => passenger.seatNumber && remainingNumbers.includes(passenger.seatNumber)) } : {}) } as import("@prisma/client").Prisma.InputJsonValue,
    } });
    await tx.payment.update({ where: { id: booking.payment!.id }, data: { status: currentPayment?.status === "REFUNDED" ? "REFUNDED" : remainingNumbers.length || currentBooking?.refundStatus === "REFUNDED" ? "PAID" : "REFUND_PENDING" } });
    if (remainingNumbers.length && booking.ticket) {
      const ticketCode = booking.bookingCode;
      if (!ticketCode) throw new Error("Confirmed booking is missing its public booking code");
      const qrToken = await signTicketQr({ bookingId: booking.id, tripId: booking.tripId, ticketCode, seatNumbers: remainingNumbers, expiresAt: new Date(booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000) });
      const oldPayload = booking.ticket.payload as Record<string, unknown>;
      await tx.ticket.update({ where: { bookingId: booking.id }, data: { qrToken, payload: { ...oldPayload, seatNumbers: remainingNumbers } } });
    }
    await tx.refundRequest.updateMany({ where: { id: refundRequest.id, status: "PROCESSING" }, data: { status: "APPROVED", refundedAmount: refundRequest.amount, adminMessage: `Razorpay refund ${gatewayRefund.id} reconciled (${gatewayRefund.status}).` } });
    await tx.bookingAuditLog.create({ data: { bookingId: booking.id, userId: guard.user.id, action: "RAZORPAY_REFUND_RECONCILED", metadata: { refundId: gatewayRefund.id, gatewayStatus: gatewayRefund.status, amountPaise: gatewayRefund.amount } } });
    return { remainingNumbers };
  }, { isolationLevel: "Serializable" });
  await invalidateSeatCache(booking.tripId);
  await publishBookingEvent(booking.tripId, "seat_released", { tripId: booking.tripId, seatTemplateIds });
  await createUserNotification({ userId: booking.userId, type: "refund_initiated", title: "Cancellation confirmed", message: `Your cancellation was confirmed. A refund of INR ${refundRequest.amount.toFixed(2)} has been initiated.`, bookingId: booking.id, tripId: booking.tripId, link: `/ticket/${encodeURIComponent(booking.id)}` }).catch((error) => logRedactedError("Unable to notify passenger after refund reconciliation", error));
  return NextResponse.json({ success: true, gatewayRefundId: gatewayRefund.id, ...finalized });
}
