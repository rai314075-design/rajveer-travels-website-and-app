import { getSession } from "@auth0/nextjs-auth0";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendRefundEmail } from "@/lib/adminNotifications";
import { z } from "zod";
import { createRazorpayRefund } from "@/lib/razorpay";
import { signTicketQr } from "@/lib/ticket";
import { invalidateSeatCache } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
export const dynamic = "force-dynamic";


async function adminUser() {
  const session = await getSession();
  if (!session?.user?.sub) return null;
  const user = await prisma.user.findUnique({ where: { auth0Id: session.user.sub } });
  return user?.role === "ADMIN" ? user : null;
}

export async function GET() {
  const user = await adminUser();
  if (!user) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const [complaints, refunds] = await Promise.all([
    prisma.complaint.findMany({ include: { user: true }, orderBy: { createdAt: "desc" } }),
    prisma.refundRequest.findMany({
      include: {
        user: true,
        booking: {
          include: {
            trip: {
              include: {
                bus: {
                  select: {
                    id: true,
                    operator: true,
                    busNumber: true,
                    type: true,
                    totalSeats: true,
                    description: true,
                    isActive: true,
                    amenities: true,
                    upiId: true,
                    paymentQrUrl: true,
                    ownerPhone: true,
                    isSoldOut: true,
                    soldOutAt: true,
                    createdAt: true,
                  },
                },
                route: {
                  select: {
                    id: true,
                    source: true,
                    destination: true,
                    pickupPoint: true,
                    dropPoint: true,
                    distanceKm: true,
                    durationMins: true,
                    isActive: true,
                    createdAt: true,
                  },
                },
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
  const user = await adminUser();
  if (!user) return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  const schema = z.object({ type: z.enum(["COMPLAINT", "REFUND"]), id: z.string(), action: z.enum(["RESOLVE", "PAY", "CANCEL"]), otp: z.string().length(6).optional() });
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid support action" }, { status: 400 });

  if (parsed.data.type === "COMPLAINT") {
    if (parsed.data.action !== "RESOLVE") return NextResponse.json({ error: "Invalid complaint action" }, { status: 400 });
    const complaint = await prisma.complaint.update({ where: { id: parsed.data.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    return NextResponse.json({ success: true, complaint });
  }

  const refund = await prisma.refundRequest.findUnique({
    where: { id: parsed.data.id },
    include: {
      user: true,
      booking: {
        include: {
          payment: true,
          ticket: true,
          seats: true,
          trip: { include: { vehicle: { include: { seatTemplates: true } } } },
        },
      },
    },
  });
  if (!refund) return NextResponse.json({ error: "Refund request not found" }, { status: 404 });
  if (parsed.data.action === "CANCEL") {
    if (!parsed.data.otp || parsed.data.otp !== refund.cancellationOtp) return NextResponse.json({ error: "The cancellation OTP is incorrect" }, { status: 400 });
    if (refund.status === "APPROVED" || refund.status === "PAID") return NextResponse.json({ error: "Cancellation was already approved" }, { status: 409 });
    const requestedSeats = Array.isArray(refund.seatNumbers) ? refund.seatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
    const canceledSeats = requestedSeats.length ? requestedSeats : refund.booking.seats.map((seat) => seat.seatNumber);
    const templateIds = refund.booking.trip.vehicle?.seatTemplates.filter((seat) => canceledSeats.includes(seat.seatNumber)).map((seat) => seat.id) ?? [];
    const result = await prisma.$transaction(async (tx) => {
      const released = await tx.seat.updateMany({ where: { bookingId: refund.bookingId, seatNumber: { in: canceledSeats }, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
      if (released.count !== canceledSeats.length) throw new Error("Cancellation seat state changed");
      if (templateIds.length) await tx.seatReservation.updateMany({
        where: { bookingId: refund.bookingId, scheduleId: refund.booking.tripId, seatTemplateId: { in: templateIds }, status: "BOOKED" },
        data: { status: "AVAILABLE", bookingId: null, lockedByUserId: null, lockedAt: null, lockedUntil: null },
      });
      const remainingSeats = await tx.seat.findMany({ where: { bookingId: refund.bookingId, status: "BOOKED" }, select: { seatNumber: true } });
      const isFullyCanceled = remainingSeats.length === 0;
      const previousInfo = refund.booking.passengerInfo as { seatNumbers?: string[]; passengerDetails?: unknown[] };
      const remainingNumbers = remainingSeats.map((seat) => seat.seatNumber);
      const passengerDetails = previousInfo.passengerDetails?.filter((passenger: any) => remainingNumbers.includes(passenger.seatNumber));
      await tx.booking.update({
        where: { id: refund.bookingId },
        data: {
          ...(isFullyCanceled ? { status: "CANCELLED", cancelledAt: new Date() } : {}),
          passengerInfo: { ...previousInfo, seatNumbers: remainingNumbers, ...(passengerDetails ? { passengerDetails } : {}) } as import("@prisma/client").Prisma.InputJsonValue,
        },
      });
      if (!isFullyCanceled && refund.booking.ticket) {
        const ticketCode = refund.booking.bookingCode;
        if (!ticketCode) throw new Error("Confirmed booking is missing its public booking code");
        const qrToken = await signTicketQr({ bookingId: refund.bookingId, tripId: refund.booking.tripId, ticketCode, seatNumbers: remainingNumbers, expiresAt: new Date(refund.booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000) });
        const oldPayload = refund.booking.ticket.payload as Record<string, unknown>;
        await tx.ticket.update({ where: { bookingId: refund.bookingId }, data: { qrToken, payload: { ...oldPayload, seatNumbers: remainingNumbers } } });
      }
      await tx.refundRequest.update({ where: { id: refund.id }, data: { status: "APPROVED" } });
      await tx.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: isFullyCanceled ? "CANCELLATION_APPROVED" : "PARTIAL_CANCELLATION_APPROVED", metadata: { canceledSeats, remainingSeats: remainingNumbers } } });
      return { isFullyCanceled, remainingNumbers };
    }, { isolationLevel: "Serializable" });
    await invalidateSeatCache(refund.booking.tripId);
    await publishBookingEvent(refund.booking.tripId, "seat_released", { tripId: refund.booking.tripId, seatTemplateIds: templateIds });
    return NextResponse.json({ success: true, message: "Cancellation completed.", ...result });
  }
  if (refund.booking.payment?.status === "PAID" && refund.booking.payment.razorpayPaymentId && refund.booking.payment.razorpayPaymentId.startsWith("pay_")) {
    const amountPaise = Math.round(Number(refund.amount) * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return NextResponse.json({ error: "Invalid refund amount" }, { status: 400 });
    try {
      const gatewayRefund = await createRazorpayRefund({
        paymentId: refund.booking.payment.razorpayPaymentId,
        amount: amountPaise,
        idempotencyKey: `refund-${refund.id}`,
        notes: { bookingId: refund.bookingId, refundRequestId: refund.id },
      });
      const updated = await prisma.$transaction(async (tx) => {
        await tx.payment.update({ where: { id: refund.booking.payment!.id }, data: { status: "REFUND_PENDING", razorpayRefundId: gatewayRefund.id } });
        return tx.refundRequest.update({ where: { id: refund.id }, data: { status: "APPROVED", adminMessage: `Razorpay refund ${gatewayRefund.id} is ${gatewayRefund.status}.` } });
      }, { isolationLevel: "Serializable" });
      await prisma.bookingAuditLog.create({ data: { bookingId: refund.bookingId, userId: user.id, action: "RAZORPAY_REFUND_REQUESTED", metadata: { refundId: gatewayRefund.id, amountPaise } } });
      return NextResponse.json({ success: true, refund: updated, gatewayRefundId: gatewayRefund.id, gatewayStatus: gatewayRefund.status });
    } catch (error) {
      console.error("Unable to create Razorpay refund", error);
      return NextResponse.json({ error: "Razorpay refund could not be initiated. Retry the same refund request." }, { status: 502 });
    }
  }
  const message = "Your refund has been processed to the UPI ID you provided.";
  const delivered = await sendRefundEmail(refund.user.email, refund.user.name, refund.amount.toString(), message);
  if (!delivered) return NextResponse.json({ error: "Refund email was not sent. Configure RESEND_API_KEY and EMAIL_FROM first." }, { status: 503 });

  const updated = await prisma.$transaction(async (tx) => {
    const request = await tx.refundRequest.update({ where: { id: refund.id }, data: { status: "PAID", adminMessage: message, processedAt: new Date() } });
    const remaining = (refund.booking.passengerInfo as { seatNumbers?: string[] }).seatNumbers ?? [];
    if (remaining.length === 0) {
      await tx.booking.update({ where: { id: refund.bookingId }, data: { status: "REFUNDED" } });
      await tx.payment.update({ where: { bookingId: refund.bookingId }, data: { status: "REFUNDED" } });
    }
    return request;
  }, { isolationLevel: "Serializable" });
  return NextResponse.json({ success: true, refund: updated });
}
