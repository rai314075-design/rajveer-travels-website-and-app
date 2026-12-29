import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { BookingPaymentStateSchema, logRedactedError } from "@rajveer/shared";
import { expireBookingHold } from "@/lib/bookingPayment";
import { isValidRecordId } from "@/lib/recordId";
import { bookingHistoryHideLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getHistoryDeleteEligibility, HISTORY_DELETE_ERROR, HISTORY_DELETE_STATUSES } from "@/lib/bookingHistoryEligibility";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to check booking status" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });

  const initial = await prisma.booking.findFirst({
    where: { id: params.id, userId: user.id },
    select: { status: true, paymentStatus: true, bookingCode: true, holdExpiresAt: true, payment: { select: { status: true } } },
  });
  if (!initial) return NextResponse.json({ error: "Booking not found" }, { status: 404 });

  let booking = initial;
  if (initial.status === "PENDING" && initial.paymentStatus === "UNPAID" && initial.holdExpiresAt && initial.holdExpiresAt <= new Date()) {
    await expireBookingHold(params.id);
    const refreshed = await prisma.booking.findFirst({
      where: { id: params.id, userId: user.id },
      select: { status: true, paymentStatus: true, bookingCode: true, holdExpiresAt: true, payment: { select: { status: true } } },
    });
    if (!refreshed) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    booking = refreshed;
  }

  const paidAndConfirmed = booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status);
  return NextResponse.json(BookingPaymentStateSchema.parse({
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    ...(paidAndConfirmed && booking.bookingCode ? { bookingCode: booking.bookingCode } : {}),
    holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
  }), { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to remove a booking from your history." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID." }, { status: 400 });

  try {
    const limit = await bookingHistoryHideLimiter.limit(user.id);
    if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
    const now = new Date();
    const arrivalCutoff = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({
        where: { id: params.id, userId: user.id },
        select: { id: true, status: true, hiddenByUserAt: true, trip: { select: { arrivalTime: true, departureTime: true } } },
      });
      if (!booking) return { kind: "missing" as const };
      if (booking.hiddenByUserAt) return { kind: "hidden" as const };

      const eligibility = getHistoryDeleteEligibility(booking, booking.trip, now);
      if (!eligibility.eligible) return { kind: "ineligible" as const, eligibleAt: eligibility.eligibleAt };

      const updated = await tx.booking.updateMany({
        where: {
          id: booking.id,
          userId: user.id,
          hiddenByUserAt: null,
          status: { in: [...HISTORY_DELETE_STATUSES] },
          trip: { is: { arrivalTime: { lt: arrivalCutoff } } },
        },
        data: { hiddenByUserAt: now },
      });
      if (updated.count === 0) {
        const current = await tx.booking.findFirst({ where: { id: booking.id, userId: user.id }, select: { hiddenByUserAt: true } });
        return current?.hiddenByUserAt ? { kind: "hidden" as const } : { kind: "ineligible" as const, eligibleAt: eligibility.eligibleAt };
      }
      await tx.bookingAuditLog.create({
        data: { bookingId: booking.id, userId: user.id, action: "USER_BOOKING_HISTORY_HIDDEN", metadata: { hiddenAt: now.toISOString() } },
      });
      return { kind: "hidden" as const };
    });
    if (result.kind === "missing") return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (result.kind === "ineligible") return NextResponse.json({ error: HISTORY_DELETE_ERROR, ...(result.eligibleAt ? { eligibleAt: result.eligibleAt.toISOString() } : {}) }, { status: 409 });
    return NextResponse.json({ success: true, hidden: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logRedactedError("Could not hide booking from user history", error);
    return NextResponse.json({ error: "Could not remove booking from history." }, { status: 500 });
  }
}
