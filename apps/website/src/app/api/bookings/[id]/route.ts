import { NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { notifyUnpaidBookingCancellation } from "@/lib/adminNotifications";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { prisma } from "@/lib/prisma";
import { BookingPaymentStateSchema } from "@rajveer/shared";
import { expireBookingHold } from "@/lib/bookingPayment";
import { isValidRecordId } from "@/lib/recordId";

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

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to delete a booking" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid booking ID" }, { status: 400 });

  const client = prisma;

  const booking = await client.booking.findFirst({
    where: { id: params.id, userId: user.id },
    include: { payment: true, user: true, trip: { include: { bus: true, route: true } } },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const unpaidActive = ["PENDING", "CONFIRMED"].includes(booking.status) && booking.payment?.status !== "PAID";
  if (!unpaidActive && !["CANCELLED", "REFUNDED"].includes(booking.status)) return NextResponse.json({ error: "This booking cannot be deleted" }, { status: 400 });
  if (booking.payment && ["CREATED", "PAID", "REFUND_PENDING"].includes(booking.payment.status)) {
    return NextResponse.json({ error: "This payment is still being processed or has been paid. Keep the booking so it can be reconciled safely." }, { status: 409 });
  }
  const banUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await client.$transaction(async (tx) => {
    await tx.seat.updateMany({ where: { bookingId: booking.id }, data: { bookingId: null } });
    await tx.complaint.deleteMany({ where: { bookingId: booking.id } });
    await tx.refundRequest.deleteMany({ where: { bookingId: booking.id } });
    await tx.payment.deleteMany({ where: { bookingId: booking.id } });
    await tx.seatReservation.deleteMany({ where: { bookingId: booking.id } });
    if (unpaidActive) await tx.user.update({ where: { id: user.id }, data: { bannedUntil: banUntil } });
    await tx.booking.delete({ where: { id: booking.id } });
  });

  if (unpaidActive) {
    await notifyUnpaidBookingCancellation({ ownerPhone: booking.trip.bus.ownerPhone, bookingId: booking.id, customerName: booking.user.name, customerPhone: booking.user.phone, busNumber: booking.trip.bus.busNumber });
    await connectMongo();
    const admins = await client.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
    await Notification.create({ userId: user.id, type: "BOOKING_CANCELLED", message: "Your unpaid booking was cancelled. Your account is suspended for 30 days because the bus owner was not contacted." });
    await Notification.insertMany(admins.map((admin) => ({ userId: admin.id, type: "BOOKING_CANCELLED", message: `${booking.user.name} cancelled unpaid booking ${booking.id} without contacting the bus owner.` })));
  }

  return NextResponse.json({ success: true, banned: unpaidActive });
}
