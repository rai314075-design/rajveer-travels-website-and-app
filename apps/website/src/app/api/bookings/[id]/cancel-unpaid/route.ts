import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isValidRecordId } from "@/lib/recordId";
import { cancellationIpLimiter, cancellationUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { invalidateSeatCache, releaseSeatLocks, seatLockKey } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { notifyUnpaidBookingCancellation } from "@/lib/adminNotifications";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { logRedactedError } from "@rajveer/shared";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to cancel this booking." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID." }, { status: 400 });
  const limited = await enforceUserAndIpRateLimits(user.id, cancellationUserLimiter, cancellationIpLimiter);
  if (limited) return limited;

  try {
    const booking = await prisma.booking.findFirst({
      where: { id: params.id, userId: user.id },
      include: {
        payment: { select: { status: true } },
        user: { select: { id: true, name: true, phone: true } },
        trip: { select: { id: true, bus: { select: { ownerPhone: true, busNumber: true } } } },
        seatReservations: { where: { status: { in: ["LOCKED", "PAYMENT_PENDING", "BOOKED"] } }, select: { scheduleId: true, seatTemplateId: true } },
      },
    });
    if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (!["PENDING", "CONFIRMED"].includes(booking.status) || booking.paymentStatus !== "UNPAID") {
      return NextResponse.json({ error: "Only an unpaid active booking can use this cancellation path." }, { status: 409 });
    }
    if (booking.payment && booking.payment.status !== "FAILED") {
      return NextResponse.json({ error: "Cancel the pending checkout using its payment cancellation flow first." }, { status: 409 });
    }

    const now = new Date();
    const bannedUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const cancelled = await prisma.$transaction(async (tx) => {
      const changed = await tx.booking.updateMany({
        where: { id: booking.id, userId: user.id, status: { in: ["PENDING", "CONFIRMED"] }, paymentStatus: "UNPAID", hiddenByUserAt: null },
        data: { status: "FAILED", paymentStatus: "FAILED", holdExpiresAt: null, cancelledAt: now },
      });
      if (changed.count !== 1) return false;
      await tx.seat.updateMany({
        where: { bookingId: booking.id, status: { in: ["BOOKED", "LOCKED"] } },
        data: { status: "AVAILABLE", bookingId: null, lockedUntil: null },
      });
      await tx.seatReservation.updateMany({
        where: { bookingId: booking.id, status: { in: ["LOCKED", "PAYMENT_PENDING", "BOOKED"] } },
        data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
      });
      await tx.user.update({ where: { id: user.id }, data: { bannedUntil } });
      await tx.bookingAuditLog.create({
        data: { bookingId: booking.id, userId: user.id, action: "USER_CANCELLED_UNPAID_BOOKING", metadata: { cancelledAt: now.toISOString(), bannedUntil: bannedUntil.toISOString() } },
      });
      return true;
    }, { isolationLevel: "Serializable" });
    if (!cancelled) return NextResponse.json({ error: "This booking changed. Refresh and try again." }, { status: 409 });

    const lockKeys = booking.seatReservations.map((hold) => seatLockKey(hold.scheduleId, hold.seatTemplateId));
    await Promise.all([
      releaseSeatLocks(lockKeys, user.id),
      invalidateSeatCache(booking.tripId),
      publishBookingEvent(booking.tripId, "seat_released", { tripId: booking.tripId, seatTemplateIds: booking.seatReservations.map((hold) => hold.seatTemplateId) }),
    ]).catch((error) => logRedactedError("Could not fully publish unpaid cancellation seat release", error));
    try {
      await notifyUnpaidBookingCancellation({ ownerPhone: booking.trip.bus.ownerPhone, bookingId: booking.id, customerName: booking.user.name, customerPhone: booking.user.phone, busNumber: booking.trip.bus.busNumber });
      await connectMongo();
      const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
      await Notification.create({ userId: user.id, type: "BOOKING_CANCELLED", message: "Your unpaid booking was cancelled. Your account is suspended for 30 days because the bus owner was not contacted." });
      await Notification.insertMany(admins.map((admin) => ({ userId: admin.id, type: "BOOKING_CANCELLED", message: "A customer cancelled an unpaid booking without contacting the bus owner." })));
    } catch (error) {
      logRedactedError("Unpaid cancellation committed; notification delivery failed", error);
    }
    return NextResponse.json({ success: true, cancelled: true, bannedUntil: bannedUntil.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logRedactedError("Could not cancel unpaid booking", error);
    return NextResponse.json({ error: "Could not cancel this booking." }, { status: 500 });
  }
}
