import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyCancellationRequest, sendCancellationReceivedEmail } from "@/lib/adminNotifications";
import { getCustomSession } from "@/lib/session";
import { logRedactedError } from "@rajveer/shared";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createUserNotification, notifyMainAdmins } from "@/lib/userNotifications";
import { cancellationIpLimiter, cancellationUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isValidRecordId } from "@/lib/recordId";
export const dynamic = "force-dynamic";


const schema = z.object({
  upiId: z.string().trim().min(3).max(255).optional(),
  seatNumbers: z.array(z.string().min(1)).min(1).max(6).optional(),
  reason: z.enum(["CHANGE_OF_PLANS", "WRONG_DATE_ROUTE", "EMERGENCY", "FOUND_ALTERNATIVE", "OTHER"]).optional(),
  note: z.string().trim().max(300).optional(),
  acceptedTerms: z.boolean().optional(),
});

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view the refund estimate", code: "UNAUTHENTICATED" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });
  const booking = await prisma.booking.findFirst({ where: { id: params.id, userId: user.id, status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, include: { seats: { select: { seatNumber: true } }, boardingRecords: { select: { id: true } }, priceBreakdown: { select: { seatNumber: true, total: true } }, trip: { select: { departureTime: true } } } });
  if (!booking) return NextResponse.json({ error: "A paid booking is required", code: "NOT_CANCELLABLE" }, { status: 404 });
  if (booking.boardingRecords.length) return NextResponse.json({ error: "A booking with boarded passengers cannot be cancelled or refunded.", code: "ALREADY_BOARDED" }, { status: 409 });
  const selectedSeats = new URL(req.url).searchParams.get("seats")?.split(",").filter(Boolean) ?? booking.seats.map((seat) => seat.seatNumber);
  const current = booking.seats.map((seat) => seat.seatNumber);
  if (!selectedSeats.length || new Set(selectedSeats).size !== selectedSeats.length || selectedSeats.some((seat) => !current.includes(seat))) return NextResponse.json({ error: "Select seats from this booking", code: "INVALID_SEATS" }, { status: 400 });
  const hours = (booking.trip.departureTime.getTime() - Date.now()) / 3_600_000;
  if (hours <= 0) return NextResponse.json({ error: "This trip has already departed", code: "DEPARTURE_PASSED" }, { status: 400 });
  const rate = hours > 24 ? 1 : 0.5;
  const snapshots = new Map(booking.priceBreakdown.map((seat) => [seat.seatNumber, seat.total]));
  const base = selectedSeats.reduce((sum, seat) => sum.add(snapshots.get(seat) ?? booking.totalAmount.div(current.length)), new Prisma.Decimal(0));
  return NextResponse.json({ estimatedRefund: base.mul(rate).toDecimalPlaces(2).toNumber(), refundPercent: Math.round(rate * 100) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to cancel a booking" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });
  const [userRate, ipRate] = await Promise.all([cancellationUserLimiter.limit(user.id), cancellationIpLimiter.limit()]);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.acceptedTerms === false || (parsed.data.reason === "OTHER" && !parsed.data.note)) {
    return NextResponse.json({ error: "Choose a reason, add a note for Other, and accept the cancellation terms." }, { status: 400 });
  }

  const ownedBooking = await prisma.booking.findFirst({ where: { id: params.id, userId: user.id }, select: { id: true, boardingRecords: { select: { id: true } } } });
  if (!ownedBooking) return NextResponse.json({ error: "A paid booking is required" }, { status: 404 });
  if (ownedBooking.boardingRecords.length) return NextResponse.json({ error: "A booking with boarded passengers cannot be cancelled or refunded.", code: "ALREADY_BOARDED" }, { status: 409 });
  const existingRequest = await prisma.refundRequest.findUnique({ where: { bookingId: params.id } });
  if (existingRequest?.userId === user.id) {
    if (existingRequest.status === "REQUESTED" || existingRequest.status === "PROCESSING") {
      return NextResponse.json({ success: true, refundId: existingRequest.id, amount: existingRequest.amount.toString(), existing: true });
    }
    return NextResponse.json(
      { error: `A cancellation request for this booking was already processed (status: ${existingRequest.status}). Contact support for further changes.`, code: "EXISTING_REFUND_REQUEST", status: existingRequest.status },
      { status: 409 },
    );
  }

  const booking = await prisma.booking.findFirst({
    where: { id: params.id, userId: user.id, status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } },
    include: {
      payment: true,
      seats: { select: { seatNumber: true } },
      priceBreakdown: { select: { seatNumber: true, total: true } },
      trip: { include: { bus: true, route: true } },
    },
  });
  if (!booking || !booking.payment || booking.payment.status !== "PAID") return NextResponse.json({ error: "A paid booking is required" }, { status: 400 });
  const currentSeatNumbers = booking.seats.map((seat) => seat.seatNumber);
  const selectedSeats = parsed.data.seatNumbers ?? currentSeatNumbers;
  if (new Set(selectedSeats).size !== selectedSeats.length || selectedSeats.some((seatNumber) => !currentSeatNumbers.includes(seatNumber))) {
    return NextResponse.json({ error: "Select only seats on this booking" }, { status: 400 });
  }
  const isRazorpayPayment = Boolean(booking.payment.razorpayPaymentId?.startsWith("pay_"));
  if (!isRazorpayPayment && !parsed.data.upiId) return NextResponse.json({ error: "UPI ID is required for a manual payment refund" }, { status: 400 });
  const hoursUntilDeparture = (booking.trip.departureTime.getTime() - Date.now()) / (1000 * 60 * 60);
  if (hoursUntilDeparture <= 0) return NextResponse.json({ error: "This trip has already departed" }, { status: 400 });
  if (booking.status !== "CONFIRMED") return NextResponse.json({ error: "This booking is not available for cancellation" }, { status: 409 });

  const lastMinute = hoursUntilDeparture <= 24;
  const snapshots = new Map(booking.priceBreakdown.map((seat) => [seat.seatNumber, seat.total]));
  const selectedBaseAmount = selectedSeats.reduce((total, seatNumber) => {
    const snapshot = snapshots.get(seatNumber);
    return total.add(snapshot ?? booking.totalAmount.div(currentSeatNumbers.length));
  }, new Prisma.Decimal(0));
  const refundRate = hoursUntilDeparture > 24 ? 1 : 0.5;
  const amount = selectedBaseAmount.mul(refundRate).toDecimalPlaces(2);
  const isFullCancellation = selectedSeats.length === currentSeatNumbers.length;
  const reason = parsed.data.reason ?? "OTHER";
  let wasCreated = true;
  let boardingConflict = false;
  const refund = await prisma.$transaction(async (tx) => {
    if (await tx.boardingRecord.count({ where: { bookingId: booking.id } })) throw new Error("BOOKING_ALREADY_PARTIALLY_BOARDED");
    const updated = await tx.booking.updateMany({ where: { id: booking.id, userId: user.id, status: "CONFIRMED" }, data: {
      status: "CANCELLATION_REQUESTED", cancellationReason: reason,
      cancellationNote: parsed.data.note ?? null, cancellationRequestedAt: new Date(), refundAmount: amount,
      refundStatus: "REQUESTED",
    } });
    if (!updated.count) throw new Error("CANCELLATION_REQUEST_RACE");
    const request = await tx.refundRequest.create({ data: {
      userId: user.id, bookingId: booking.id, upiId: parsed.data.upiId ?? "RAZORPAY", amount,
      cancellationOtp: null, seatNumbers: selectedSeats, reason, note: parsed.data.note ?? null,
      acceptedTermsAt: parsed.data.acceptedTerms ? new Date() : null,
    } });
    await tx.bookingAuditLog.create({ data: { bookingId: booking.id, userId: user.id, action: isFullCancellation ? "FULL_CANCELLATION_REQUESTED" : "PARTIAL_CANCELLATION_REQUESTED", metadata: { seatNumbers: selectedSeats, amount: amount.toString(), reason } } });
    return request;
  }, { isolationLevel: "Serializable" }).catch(async (error: unknown) => {
    const code = (error as { code?: string })?.code;
    if (error instanceof Error && error.message === "BOOKING_ALREADY_PARTIALLY_BOARDED") { boardingConflict = true; return null; }
    if (code === "P2034") { wasCreated = false; return prisma.refundRequest.findFirst({ where: { bookingId: booking.id, userId: user.id } }); }
    if (code === "P2002" || (error instanceof Error && error.message === "CANCELLATION_REQUEST_RACE")) {
      wasCreated = false;
      return prisma.refundRequest.findFirst({ where: { bookingId: booking.id, userId: user.id } });
    }
    throw error;
  });
  if (boardingConflict) return NextResponse.json({ error: "A booking with boarded passengers cannot be cancelled or refunded.", code: "ALREADY_BOARDED" }, { status: 409 });
  if (!refund) return NextResponse.json({ error: "Cancellation request could not be created. Refresh and try again.", code: "REQUEST_CONFLICT" }, { status: 409 });
  if (!wasCreated) return NextResponse.json({ success: true, refundId: refund.id, amount: refund.amount.toString(), existing: true });
  await notifyCancellationRequest({ busOwnerAdminId: booking.trip.bus.ownerId, busOwnerPhone: booking.trip.bus.ownerPhone, bookingId: booking.id, customerName: user.name, customerEmail: user.email, customerPhone: user.phone || null, busNumber: booking.trip.bus.busNumber, source: booking.trip.route.source, destination: booking.trip.route.destination, departureTime: booking.trip.departureTime }).catch((error) => logRedactedError("Unable to notify bus owner about cancellation request", error));
  await sendCancellationReceivedEmail(user.email, user.name, booking.id).catch((error) => logRedactedError("Unable to email cancellation receipt", error));
  const alert = { type: "cancellation_requested" as const, title: "Cancellation request received", message: "We received your request. An admin will call to verify it; your selected seats remain booked for now.", link: `/ticket/${encodeURIComponent(booking.id)}`, tripId: booking.tripId, bookingId: booking.id };
  await Promise.all([
    createUserNotification({ ...alert, userId: user.id }).catch((error) => logRedactedError("Unable to create passenger cancellation notification", error)),
    createUserNotification({ ...alert, userId: booking.trip.bus.ownerId, title: "New cancellation to verify", message: "A passenger cancellation request needs a phone verification. Open the admin cancellation queue.", link: "/admin/support" }).catch((error) => logRedactedError("Unable to create owner cancellation notification", error)),
    notifyMainAdmins({ ...alert, title: "New cancellation to verify", message: "A passenger cancellation request needs a phone verification. Open the admin cancellation queue.", link: "/super-admin/cancellations" }).catch((error) => logRedactedError("Unable to notify main admins about cancellation request", error)),
  ]);
  return NextResponse.json({ success: true, refundId: refund.id, amount: amount.toString(), lastMinute });
}
