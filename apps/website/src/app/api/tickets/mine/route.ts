import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { normalizeBusImageGallery } from "@rajveer/shared";

export const dynamic = "force-dynamic";

function serializeTicket(booking: {
  id: string;
  ticketCode: string | null;
  bookingCode: string | null;
  status: string;
  totalAmount: unknown;
  createdAt: Date;
  passengerInfo: unknown;
  boardedAt: Date | null;
  boardedBy: string | null;
  refundRequest: { status: string; amount: unknown; adminMessage: string | null } | null;
  seats: Array<{ seatNumber: string }>;
  ticket: { qrToken: string; pnr: string } | null;
  trip: {
    id: string;
    departureTime: Date;
    arrivalTime: Date;
    bus: { busNumber: string; operator: string; type: string; images: string[]; imageMetadata: unknown };
    route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
  };
}) {
  const savedSeatNumbers = (booking.passengerInfo as { seatNumbers?: unknown } | null)?.seatNumbers;
  const seatNumbers = booking.seats.length
    ? booking.seats.map((seat: { seatNumber: string }) => seat.seatNumber)
    : Array.isArray(savedSeatNumbers) ? savedSeatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
  return {
    id: booking.id,
    ticketCode: booking.bookingCode ?? booking.ticketCode,
    status: booking.status,
    totalAmount: Number(booking.totalAmount),
    createdAt: booking.createdAt,
    passengerInfo: booking.passengerInfo,
    boardedAt: booking.boardedAt,
    boardedBy: booking.boardedBy,
    cancellation: booking.refundRequest
      ? { status: booking.refundRequest.status, amount: Number(booking.refundRequest.amount), message: booking.refundRequest.adminMessage }
      : null,
    trip: {
      id: booking.trip.id,
      departureTime: booking.trip.departureTime,
      arrivalTime: booking.trip.arrivalTime,
      bus: {
        busNumber: booking.trip.bus.busNumber,
        operator: booking.trip.bus.operator,
        type: booking.trip.bus.type,
        imageGallery: normalizeBusImageGallery(booking.trip.bus.images, booking.trip.bus.imageMetadata),
      },
      route: {
        source: booking.trip.route.source,
        destination: booking.trip.route.destination,
        pickupPoint: booking.trip.route.pickupPoint,
        dropPoint: booking.trip.route.dropPoint,
      },
    },
    seatNumbers,
  };
}

async function getTickets(userId: string) {
  const bookings = await prisma.booking.findMany({
    where: {
      userId,
      paymentStatus: "PAID",
      payment: { is: { status: "PAID" } },
      status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"] },
      bookingCode: { not: null },
    },
    orderBy: { trip: { departureTime: "asc" } },
    include: {
      seats: { select: { seatNumber: true } },
      ticket: { select: { qrToken: true, pnr: true } },
      refundRequest: { select: { status: true, amount: true, adminMessage: true } },
      trip: {
        select: {
          id: true,
          departureTime: true,
          arrivalTime: true,
          bus: { select: { busNumber: true, operator: true, type: true, images: true, imageMetadata: true } },
          route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
        },
      },
    },
  });

  return bookings.map((booking) => {
    const ticket = serializeTicket(booking);
    return { ...ticket, qrToken: booking.paymentStatus === "PAID" ? booking.ticket?.qrToken : undefined };
  });
}

export async function GET() {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view tickets" }, { status: 401 });
  return NextResponse.json({ tickets: await getTickets(user.id) }, {
    headers: { "Cache-Control": "private, no-cache, must-revalidate" },
  });
}
