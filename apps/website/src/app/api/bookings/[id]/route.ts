import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { BookingPaymentStateSchema, logRedactedError } from "@rajveer/shared";
import { expireBookingHold } from "@/lib/bookingPayment";
import { isValidRecordId } from "@/lib/recordId";
import { bookingHistoryHideLimiter, RateLimiter } from "@/lib/rate-limiter";
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to check booking status" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });

  await expireBookingHold(params.id);
  const booking = await prisma.booking.findFirst({
    where: { id: params.id, userId: user.id },
    select: { status: true, paymentStatus: true, bookingCode: true, holdExpiresAt: true, payment: { select: { status: true } } },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });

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
    let booking = await prisma.booking.findFirst({
      where: { id: params.id, userId: user.id },
      select: {
        id: true, status: true, paymentStatus: true, refundStatus: true, holdExpiresAt: true, hiddenByUserAt: true,
        payment: { select: { status: true } },
        refundRequest: { select: { status: true } },
        trip: { select: { departureTime: true } },
      },
    });
    if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (booking.hiddenByUserAt) return NextResponse.json({ success: true, hidden: true }, { headers: { "Cache-Control": "no-store" } });
    const limit = await bookingHistoryHideLimiter.limit(user.id);
    if (!limit.success) return RateLimiter.createRateLimitResponse(limit);

    if (booking.status === "PENDING" && booking.paymentStatus === "UNPAID" && booking.holdExpiresAt && booking.holdExpiresAt <= new Date()) {
      await expireBookingHold(booking.id);
      booking = await prisma.booking.findFirst({
        where: { id: params.id, userId: user.id },
        select: {
          id: true, status: true, paymentStatus: true, refundStatus: true, holdExpiresAt: true, hiddenByUserAt: true,
          payment: { select: { status: true } },
          refundRequest: { select: { status: true } },
          trip: { select: { departureTime: true } },
        },
      });
      if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
      if (booking.hiddenByUserAt) return NextResponse.json({ success: true, hidden: true }, { headers: { "Cache-Control": "no-store" } });
    }

    const now = new Date();
    const tripHasEnded = booking.trip.departureTime <= now
      && ["CONFIRMED", "BOARDED", "COMPLETED"].includes(booking.status)
      && booking.paymentStatus === "PAID"
      && booking.payment?.status === "PAID";
    const refundSettled = ["CANCELLED", "REFUNDED"].includes(booking.status)
      && booking.refundStatus === "REFUNDED"
      && booking.payment?.status === "REFUNDED"
      && booking.refundRequest?.status === "PAID";
    const expiredUnpaid = booking.status === "EXPIRED"
      && booking.paymentStatus === "UNPAID"
      && (!booking.payment || booking.payment.status === "FAILED");
    if (!tripHasEnded && !refundSettled && !expiredUnpaid) {
      return NextResponse.json({ error: "This booking is not eligible to be removed from your history yet." }, { status: 409 });
    }

    const eligibility: Prisma.BookingWhereInput = {
      OR: [
        {
          status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] },
          paymentStatus: "PAID",
          payment: { is: { status: "PAID" } },
          trip: { departureTime: { lte: now } },
        },
        {
          status: { in: ["CANCELLED", "REFUNDED"] },
          refundStatus: "REFUNDED",
          payment: { is: { status: "REFUNDED" } },
          refundRequest: { is: { status: "PAID" } },
        },
        {
          status: "EXPIRED",
          paymentStatus: "UNPAID",
          OR: [{ payment: { is: null } }, { payment: { is: { status: "FAILED" } } }],
        },
      ],
    };
    const updated = await prisma.booking.updateMany({
      where: { id: params.id, userId: user.id, hiddenByUserAt: null, ...eligibility },
      data: { hiddenByUserAt: now },
    });
    if (updated.count === 1) return NextResponse.json({ success: true, hidden: true }, { headers: { "Cache-Control": "no-store" } });

    const current = await prisma.booking.findFirst({ where: { id: params.id, userId: user.id }, select: { hiddenByUserAt: true } });
    if (!current) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    if (current.hiddenByUserAt) return NextResponse.json({ success: true, hidden: true }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "This booking is not eligible to be removed from your history yet." }, { status: 409 });
  } catch (error) {
    logRedactedError("Could not hide booking from user history", error);
    return NextResponse.json({ error: "Could not remove booking from history." }, { status: 500 });
  }
}
