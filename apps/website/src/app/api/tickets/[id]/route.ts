import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { signTicketQr } from "@/lib/ticket";
import { isValidRecordId } from "@/lib/recordId";
import { getBoardingState } from "@/lib/boarding";
import { normalizeBusImageGallery } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view this ticket" }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid ticket ID" }, { status: 400 });

  const booking = await prisma.booking.findFirst({
    where: {
      id: params.id,
      userId: user.id,
      paymentStatus: "PAID",
      payment: { is: { status: "PAID" } },
      status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"] },
      bookingCode: { not: null },
    },
    include: {
      seats: { select: { seatNumber: true } },
      boardingRecords: { select: { seatNumber: true, boardedAt: true, boardedBy: true } },
      ticket: { select: { qrToken: true, pnr: true } },
      refundRequest: { select: { status: true, amount: true, adminMessage: true } },
      trip: {
        select: {
          id: true, departureTime: true, arrivalTime: true,
          bus: { select: { busNumber: true, operator: true, type: true, images: true, imageMetadata: true } },
          route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
        },
      },
    },
  });
  if (!booking) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });

  const savedSeatNumbers = (booking.passengerInfo as { seatNumbers?: unknown } | null)?.seatNumbers;
  const seatNumbers = booking.seats.length
    ? booking.seats.map((seat) => seat.seatNumber)
    : Array.isArray(savedSeatNumbers) ? savedSeatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
  const ticketCode = booking.bookingCode;
  if (!ticketCode) return NextResponse.json({ error: "Confirmed ticket code is unavailable" }, { status: 409 });
  const boardingState = getBoardingState({
    seatNumbers,
    records: booking.boardingRecords,
    legacyStatus: booking.status,
    legacyBoardedAt: booking.boardedAt,
    legacyBoardedBy: booking.boardedBy,
  });
  let qrToken = booking.ticket?.qrToken;
  if (!qrToken) {
    qrToken = await signTicketQr({
      bookingId: booking.id,
      tripId: booking.trip.id,
      ticketCode,
      seatNumbers,
      expiresAt: new Date(booking.trip.departureTime.getTime() + 24 * 60 * 60 * 1000),
    });
    await prisma.ticket.upsert({
      where: { bookingId: booking.id },
      create: {
        bookingId: booking.id,
        pnr: ticketCode,
        qrToken,
        payload: { bookingId: booking.id, tripId: booking.trip.id, seatNumbers },
      },
      update: {
        qrToken,
        payload: { bookingId: booking.id, tripId: booking.trip.id, seatNumbers },
      },
    });
  }

  return NextResponse.json({
    ticket: {
      id: booking.id,
      ticketCode,
      status: booking.status,
      totalAmount: Number(booking.totalAmount),
      createdAt: booking.createdAt,
      passengerInfo: booking.passengerInfo,
      boardedAt: booking.boardedAt,
      boardedBy: booking.boardedBy,
      cancellation: booking.refundRequest
        ? { status: booking.refundRequest.status, amount: Number(booking.refundRequest.amount), message: booking.refundRequest.adminMessage }
        : null,
      trip: { ...booking.trip, bus: { ...booking.trip.bus, imageGallery: normalizeBusImageGallery(booking.trip.bus.images, booking.trip.bus.imageMetadata) } },
      seatNumbers,
      boardedSeatNumbers: boardingState.boardedSeatNumbers,
      remainingSeatNumbers: boardingState.remainingSeatNumbers,
      qrToken,
    },
  });
}
