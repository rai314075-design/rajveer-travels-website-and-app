import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";
import { sendRefundEmail } from "@/lib/adminNotifications";
import { z } from "zod";
import { createRazorpayRefund, fetchRazorpayPayment } from "@/lib/razorpay";
import { signTicketQr } from "@/lib/ticket";
import { invalidateSeatCache } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { createUserNotification, notifyMainAdmins } from "@/lib/userNotifications";
import { cancellationApprovalLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";
export const dynamic = "force-dynamic";


async function adminUser(request: NextRequest) {
  const guard = await requireAdmin(request);
  return guard.ok ? guard.user : null;
}

export async function GET(request: NextRequest) {
  const user = await adminUser(request);
  if (!user) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const [complaints, refunds] = await Promise.all([
    prisma.complaint.findMany({ where: user.role === "SUPER_ADMIN" ? {} : { booking: { is: ownedBookingWhere(user) } }, include: { user: { select: { id: true, name: true, email: true, phone: true } }, booking: { include: { trip: { include: { bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } } } } } } }, orderBy: { createdAt: "desc" } }),
    prisma.refundRequest.findMany({
      where: { booking: ownedBookingWhere(user) },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        booking: {
          include: {
            payment: { select: { amount: true } },
            trip: {
              include: {
                bus: { select: { id: true, busNumber: true, ownerPhone: true } },
                route: { select: { source: true, destination: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return NextResponse.json({ complaints, refunds });
}

export async function PATCH(req: NextRequest) {
  const user = await adminUser(req);
  if (!user) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const limit = await cancellationApprovalLimiter.limit(user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const schema = z.object({ type: z.enum(["COMPLAINT", "REFUND"]), id: z.string().min(1), action: z.enum(["RESOLVE", "PAY", "CANCEL"]), otp: z.string().max(300).optional(), verificationNote: z.string().max(300).optional() });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid support action" }, { status: 400 });

  if (parsed.data.type === "COMPLAINT") {
    if (parsed.data.action !== "RESOLVE") return NextResponse.json({ error: "Invalid complaint action" }, { status: 400 });
    const visible = await prisma.complaint.findFirst({ where: { id: parsed.data.id, ...(user.role === "SUPER_ADMIN" ? {} : { booking: { is: ownedBookingWhere(user) } }) }, select: { id: true } });
    if (!visible) return NextResponse.json({ error: "Complaint not found" }, { status: 404 });
    const complaint = await prisma.complaint.update({ where: { id: visible.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    return NextResponse.json({ success: true, complaint });
  }

  const refund = await prisma.refundRequest.findFirst({
    where: { id: parsed.data.id, booking: ownedBookingWhere(user) },
    include: {
      user: true,
      booking: {
        include: {
          payment: true,
          ticket: true,
          seats: true,
          trip: { include: { bus: { select: { ownerId: true } }, vehicle: { include: { seatTemplates: true } } } },
        },
      },
    },
  });
  if (!refund) return NextResponse.json({ error: "Refund request not found" }, { status: 404 });
  if (parsed.data.action === "CANCEL") {
    if (refund.status !== "REQUESTED") return NextResponse.json({ error: "This request is no longer pending" }, { status: 409 });
    await prisma.$transaction(async (tx) => {
      await tx.refundRequest.update({ where: { id: refund.id }, data: { status: "REJECTED", processedAt: new Date(), adminMessage: parsed.data.verificationNote?.trim() || parsed.data.otp?.trim().slice(0, 300) || "Request rejected; ticket remains active." } });
      await tx.booking.updateMany({ where: { id: refund.bookingId, status: "CANCELLATION_REQUESTED" }, data: { status: "CONFIRMED", cancellationRequestedAt: null, cancellationReason: null, cancellationNote: null, refundAmount: null } });
      await tx.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: "CANCELLATION_REJECTED", metadata: { note: parsed.data.verificationNote?.trim() ?? null } } });
    });
    await createUserNotification({ userId: refund.userId, type: "cancellation_rejected", title: "Cancellation request closed", message: "Your cancellation request was declined. Your ticket and seats remain active.", bookingId: refund.bookingId, tripId: refund.booking.tripId, link: `/ticket/${encodeURIComponent(refund.bookingId)}` }).catch((error) => logRedactedError("Unable to notify passenger about cancellation rejection", error));
    return NextResponse.json({ success: true, message: "Request rejected. The ticket remains active." });
  }
  if (refund.status !== "REQUESTED") return NextResponse.json({ error: "This request is no longer pending", code: "ALREADY_PROCESSED" }, { status: 409 });
  if (refund.booking.payment?.status === "PAID" && refund.booking.payment.razorpayPaymentId && refund.booking.payment.razorpayPaymentId.startsWith("pay_") && Number(refund.amount) > 0) {
    const amountPaise = Math.round(Number(refund.amount) * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return NextResponse.json({ error: "Invalid refund amount" }, { status: 400 });
    const verificationNote = parsed.data.verificationNote?.trim() || "Verified with passenger by phone";
    const claim = await prisma.$transaction(async (tx) => {
      const bookingClaim = await tx.booking.updateMany({ where: { id: refund.bookingId, status: "CANCELLATION_REQUESTED", razorpayRefundId: null }, data: { status: "REFUND_PROCESSING", refundStatus: "INITIATED", verifiedByAdminId: user.id, verifiedAt: new Date(), verificationNote, callAttempts: { increment: 1 }, refundError: null } });
      if (!bookingClaim.count) return false;
      const requestClaim = await tx.refundRequest.updateMany({ where: { id: refund.id, status: "REQUESTED" }, data: { status: "PROCESSING", verificationNote, verifiedByAdminId: user.id, verifiedAt: new Date(), callAttempts: { increment: 1 }, refundError: null } });
      return requestClaim.count === 1;
    });
    if (!claim) return NextResponse.json({ error: "Cancellation is already being processed or is no longer pending", code: "ALREADY_PROCESSING" }, { status: 409 });
    let gatewayRefund: { id: string; status: string; amount: number } | null = null;
    try {
      const paymentState = await fetchRazorpayPayment(refund.booking.payment.razorpayPaymentId);
      if (!Number.isSafeInteger(paymentState.amount_refunded) || paymentState.amount_refunded + amountPaise > Math.round(Number(refund.booking.payment.amount) * 100)) {
        throw new Error("Refund amount would exceed the amount paid");
      }
      const createdRefund = await createRazorpayRefund({
        paymentId: refund.booking.payment.razorpayPaymentId,
        amount: amountPaise,
        idempotencyKey: `refund-${refund.id}`,
        notes: { bookingId: refund.bookingId, refundRequestId: refund.id, reason: refund.reason ?? "OTHER", verifiedBy: user.email },
      });
      gatewayRefund = createdRefund;
      await prisma.$transaction(async (tx) => {
        await tx.booking.update({ where: { id: refund.bookingId }, data: { razorpayRefundId: createdRefund.id } });
        await tx.payment.update({ where: { id: refund.booking.payment!.id }, data: { razorpayRefundId: createdRefund.id } });
      });
      const selectedSeats = Array.isArray(refund.seatNumbers) ? refund.seatNumbers.filter((seat): seat is string => typeof seat === "string") : refund.booking.seats.map((seat) => seat.seatNumber);
      const templateIds = refund.booking.trip.vehicle?.seatTemplates.filter((seat) => selectedSeats.includes(seat.seatNumber)).map((seat) => seat.id) ?? [];
      await prisma.$transaction(async (tx) => {
        const released = await tx.seat.updateMany({ where: { bookingId: refund.bookingId, seatNumber: { in: selectedSeats }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
        if (released.count !== selectedSeats.length) throw new Error("Refund created but cancellation seats require reconciliation");
        await tx.bookingSeat.deleteMany({ where: { bookingId: refund.bookingId, seatNumber: { in: selectedSeats } } });
        if (templateIds.length) await tx.seatReservation.updateMany({ where: { bookingId: refund.bookingId, scheduleId: refund.booking.tripId, seatTemplateId: { in: templateIds }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null, lockedByUserId: null, lockedAt: null, lockedUntil: null } });
        const remaining = await tx.seat.findMany({ where: { bookingId: refund.bookingId, status: "BOOKED" }, select: { seatNumber: true } });
        const remainingNumbers = remaining.map((seat) => seat.seatNumber);
        const passengerInfo = refund.booking.passengerInfo as { seatNumbers?: string[]; passengerDetails?: { seatNumber?: string }[] };
        const currentBooking = await tx.booking.findUnique({ where: { id: refund.bookingId }, select: { refundStatus: true } });
        const currentPayment = await tx.payment.findUnique({ where: { id: refund.booking.payment!.id }, select: { status: true } });
        await tx.booking.update({ where: { id: refund.bookingId }, data: {
          status: remainingNumbers.length ? "CONFIRMED" : "CANCELLED", cancelledAt: remainingNumbers.length ? null : new Date(),
          refundStatus: currentBooking?.refundStatus === "REFUNDED" ? "REFUNDED" : "INITIATED", razorpayRefundId: createdRefund.id, refundedAmount: refund.amount,
          passengerInfo: { ...passengerInfo, seatNumbers: remainingNumbers, ...(passengerInfo.passengerDetails ? { passengerDetails: passengerInfo.passengerDetails.filter((passenger) => passenger.seatNumber && remainingNumbers.includes(passenger.seatNumber)) } : {}) } as import("@prisma/client").Prisma.InputJsonValue,
        } });
        await tx.payment.update({ where: { id: refund.booking.payment!.id }, data: { status: currentPayment?.status === "REFUNDED" ? "REFUNDED" : remainingNumbers.length || currentBooking?.refundStatus === "REFUNDED" ? "PAID" : "REFUND_PENDING", razorpayRefundId: createdRefund.id } });
        if (remainingNumbers.length && refund.booking.ticket) {
          const ticketCode = refund.booking.bookingCode;
          if (!ticketCode) throw new Error("Confirmed booking is missing its public booking code");
          const qrToken = await signTicketQr({ bookingId: refund.bookingId, tripId: refund.booking.tripId, ticketCode, seatNumbers: remainingNumbers, expiresAt: new Date(refund.booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000) });
          const oldPayload = refund.booking.ticket.payload as Record<string, unknown>;
          await tx.ticket.update({ where: { bookingId: refund.bookingId }, data: { qrToken, payload: { ...oldPayload, seatNumbers: remainingNumbers } } });
        }
        await tx.refundRequest.updateMany({ where: { id: refund.id, status: "PROCESSING" }, data: { status: "APPROVED", refundedAmount: refund.amount, adminMessage: `Razorpay refund ${createdRefund.id} is ${createdRefund.status}.` } });
        await tx.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: "RAZORPAY_REFUND_REQUESTED", metadata: { refundId: createdRefund.id, amountPaise, verificationNote } } });
      }, { isolationLevel: "Serializable" });
      await invalidateSeatCache(refund.booking.tripId);
      await publishBookingEvent(refund.booking.tripId, "seat_released", { tripId: refund.booking.tripId, seatTemplateIds: templateIds });
      await createUserNotification({ userId: refund.userId, type: "refund_initiated", title: "Cancellation confirmed", message: `Your cancellation was confirmed. A refund of INR ${refund.amount.toFixed(2)} has been initiated; it may take 5 to 7 working days.`, bookingId: refund.bookingId, tripId: refund.booking.tripId, link: `/ticket/${encodeURIComponent(refund.bookingId)}` }).catch((error) => logRedactedError("Unable to notify passenger about refund initiation", error));
      return NextResponse.json({ success: true, gatewayRefundId: createdRefund.id, gatewayStatus: createdRefund.status });
    } catch (error) {
      logRedactedError("Unable to create Razorpay refund", error);
      if (gatewayRefund) {
        await prisma.$transaction(async (tx) => {
          await tx.booking.updateMany({ where: { id: refund.bookingId, status: "REFUND_PROCESSING" }, data: { razorpayRefundId: gatewayRefund!.id, refundError: "Refund created; cancellation finalization needs reconciliation." } });
          await tx.payment.update({ where: { id: refund.booking.payment!.id }, data: { status: "REFUND_PENDING", razorpayRefundId: gatewayRefund!.id } });
          await tx.refundRequest.updateMany({ where: { id: refund.id, status: "PROCESSING" }, data: { adminMessage: `Refund ${gatewayRefund!.id} created; reconciliation is required.`, refundError: "Refund created; cancellation finalization needs reconciliation." } });
        });
        return NextResponse.json({ success: true, reconciliationRequired: true, gatewayRefundId: gatewayRefund.id, code: "REFUND_CREATED_RECONCILE_REQUIRED" }, { status: 202 });
      }
      await prisma.$transaction(async (tx) => {
        await tx.booking.updateMany({ where: { id: refund.bookingId, status: "REFUND_PROCESSING" }, data: { status: "CANCELLATION_REQUESTED", refundStatus: "FAILED", refundError: error instanceof Error ? error.message.slice(0, 500) : "Razorpay refund failed" } });
        await tx.refundRequest.updateMany({ where: { id: refund.id, status: "PROCESSING" }, data: { status: "REQUESTED", refundError: error instanceof Error ? error.message.slice(0, 500) : "Razorpay refund failed" } });
        await tx.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: "RAZORPAY_REFUND_FAILED", metadata: { error: error instanceof Error ? error.message.slice(0, 300) : "Unknown failure" } } });
      });
      await Promise.all([
        createUserNotification({ userId: refund.booking.trip.bus.ownerId, type: "refund_failed", title: "Refund failed", message: "A cancellation refund failed at the payment provider. Review and retry it from the admin queue.", bookingId: refund.bookingId, tripId: refund.booking.tripId, link: "/admin/support" }).catch((notificationError) => logRedactedError("Unable to notify bus owner about refund failure", notificationError)),
        notifyMainAdmins({ type: "refund_failed", title: "Refund failed", message: "A cancellation refund failed at the payment provider. Review and retry it from the admin queue.", bookingId: refund.bookingId, tripId: refund.booking.tripId, link: "/super-admin/cancellations" }).catch((notificationError) => logRedactedError("Unable to notify main admins about refund failure", notificationError)),
      ]);
      return NextResponse.json({ error: "Razorpay refund could not be initiated. Retry the same refund request." }, { status: 502 });
    }
  }
  const zeroRefund = Number(refund.amount) === 0;
  const message = zeroRefund ? "Cancellation completed with no refund under the cancellation policy." : "Your refund has been processed to the UPI ID you provided.";
  const manualClaim = await prisma.refundRequest.updateMany({
    where: { id: refund.id, status: "REQUESTED" },
    data: { status: "PROCESSING", verifiedByAdminId: user.id, verifiedAt: new Date(), verificationNote: parsed.data.verificationNote?.trim() ?? null },
  });
  if (!manualClaim.count) {
    return NextResponse.json({ error: "Cancellation is already being processed or is no longer pending", code: "ALREADY_PROCESSING" }, { status: 409 });
  }
  const delivered = zeroRefund || await sendRefundEmail(refund.user.email, refund.user.name, refund.amount.toString(), message);
  if (!delivered) {
    await prisma.refundRequest.updateMany({ where: { id: refund.id, status: "PROCESSING" }, data: { status: "REQUESTED" } });
    return NextResponse.json({ error: "Refund email was not sent. Configure RESEND_API_KEY and EMAIL_FROM first." }, { status: 503 });
  }

  const selectedSeats = Array.isArray(refund.seatNumbers) ? refund.seatNumbers.filter((seat): seat is string => typeof seat === "string") : refund.booking.seats.map((seat) => seat.seatNumber);
  const templateIds = refund.booking.trip.vehicle?.seatTemplates.filter((seat) => selectedSeats.includes(seat.seatNumber)).map((seat) => seat.id) ?? [];
  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const released = await tx.seat.updateMany({ where: { bookingId: refund.bookingId, seatNumber: { in: selectedSeats }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
      if (released.count !== selectedSeats.length) throw new Error("Cancellation seat state changed");
      await tx.bookingSeat.deleteMany({ where: { bookingId: refund.bookingId, seatNumber: { in: selectedSeats } } });
      if (templateIds.length) await tx.seatReservation.updateMany({ where: { bookingId: refund.bookingId, scheduleId: refund.booking.tripId, seatTemplateId: { in: templateIds }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null, lockedByUserId: null, lockedAt: null, lockedUntil: null } });
      const remaining = await tx.seat.findMany({ where: { bookingId: refund.bookingId, status: "BOOKED" }, select: { seatNumber: true } });
      const remainingNumbers = remaining.map((seat) => seat.seatNumber);
      const previousInfo = refund.booking.passengerInfo as { seatNumbers?: string[]; passengerDetails?: { seatNumber?: string }[] };
      await tx.booking.update({ where: { id: refund.bookingId }, data: {
        status: remainingNumbers.length ? "CONFIRMED" : "CANCELLED", cancelledAt: remainingNumbers.length ? null : new Date(),
        refundStatus: "REFUNDED", refundedAmount: refund.amount,
        passengerInfo: { ...previousInfo, seatNumbers: remainingNumbers, ...(previousInfo.passengerDetails ? { passengerDetails: previousInfo.passengerDetails.filter((passenger) => passenger.seatNumber && remainingNumbers.includes(passenger.seatNumber)) } : {}) } as import("@prisma/client").Prisma.InputJsonValue,
      } });
      if (!remainingNumbers.length) await tx.payment.update({ where: { bookingId: refund.bookingId }, data: { status: "REFUNDED" } });
      else if (refund.booking.ticket) {
        const ticketCode = refund.booking.bookingCode;
        if (!ticketCode) throw new Error("Confirmed booking is missing its public booking code");
        const qrToken = await signTicketQr({ bookingId: refund.bookingId, tripId: refund.booking.tripId, ticketCode, seatNumbers: remainingNumbers, expiresAt: new Date(refund.booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000) });
        const oldPayload = refund.booking.ticket.payload as Record<string, unknown>;
        await tx.ticket.update({ where: { bookingId: refund.bookingId }, data: { qrToken, payload: { ...oldPayload, seatNumbers: remainingNumbers } } });
      }
      const request = await tx.refundRequest.update({ where: { id: refund.id }, data: { status: "PAID", refundedAmount: refund.amount, adminMessage: message, processedAt: new Date(), verifiedByAdminId: user.id, verifiedAt: new Date(), verificationNote: parsed.data.verificationNote?.trim() ?? null } });
      await tx.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: "MANUAL_REFUND_PROCESSED", metadata: { amount: refund.amount.toString(), selectedSeats, verificationNote: parsed.data.verificationNote?.trim() ?? null } } });
      return request;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    await prisma.refundRequest.updateMany({ where: { id: refund.id, status: "PROCESSING" }, data: { status: "REQUESTED" } }).catch((resetError) => logRedactedError("Unable to release manual refund claim", resetError));
    logRedactedError("Unable to complete manual refund", error);
    return NextResponse.json({ error: "Could not complete refund. Refresh and try again." }, { status: 500 });
  }
  await invalidateSeatCache(refund.booking.tripId);
  await publishBookingEvent(refund.booking.tripId, "seat_released", { tripId: refund.booking.tripId, seatTemplateIds: templateIds });
  await createUserNotification({ userId: refund.userId, type: "refund_processed", title: "Refund processed", message: `Your cancellation refund of INR ${refund.amount.toFixed(2)} has been processed.`, bookingId: refund.bookingId, tripId: refund.booking.tripId, link: `/ticket/${encodeURIComponent(refund.bookingId)}` }).catch((error) => logRedactedError("Unable to notify passenger about manual refund", error));
  return NextResponse.json({ success: true, refund: updated });
}
