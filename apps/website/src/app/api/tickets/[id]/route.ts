import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view this ticket" }, { status: 401 });

  const booking = await prisma.booking.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      seats: { select: { seatNumber: true } },
      ticket: { select: { qrToken: true, pnr: true } },
      refundRequest: { select: { status: true, amount: true, adminMessage: true } },
      trip: {
        select: {
          id: true, departureTime: true, arrivalTime: true,
          bus: { select: { busNumber: true, operator: true, type: true } },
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
  const qrToken = booking.status === "CONFIRMED" ? booking.ticket?.qrToken : undefined;

  return NextResponse.json({
    ticket: {
      id: booking.id,
      ticketCode: booking.ticketCode,
      status: booking.status,
      totalAmount: Number(booking.totalAmount),
      createdAt: booking.createdAt,
      passengerInfo: booking.passengerInfo,
      boardedAt: booking.boardedAt,
      boardedBy: booking.boardedBy,
      cancellation: booking.refundRequest
        ? { status: booking.refundRequest.status, amount: Number(booking.refundRequest.amount), message: booking.refundRequest.adminMessage }
        : null,
      trip: booking.trip,
      seatNumbers,
      qrToken,
    },
  });
}
