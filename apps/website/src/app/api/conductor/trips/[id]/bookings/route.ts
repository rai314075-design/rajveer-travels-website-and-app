import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { CONDUCTOR_PASSENGER_WINDOW } from "@/lib/todaysPassengers";
import { conductorBusinessDate } from "@/lib/conductorDate";
import { z } from "zod";
import { isValidRecordId } from "@/lib/recordId";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await isConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const requestedDate = new URL(req.url).searchParams.get("date") ?? conductorBusinessDate();
  const validatedDate = dateSchema.safeParse(requestedDate);
  if (!validatedDate.success) {
    return NextResponse.json({ error: "date must be a valid YYYY-MM-DD date." }, { status: 400 });
  }
  const start = new Date(`${validatedDate.data}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const now = new Date();
  const trip = await prisma.trip.findFirst({
    where: {
      id: params.id,
      isActive: true,
      deletedAt: null,
      bus: { isActive: true, deletedAt: null },
      departureTime: { gte: new Date(now.getTime() - CONDUCTOR_PASSENGER_WINDOW.beforeDepartureMs), lte: new Date(now.getTime() + CONDUCTOR_PASSENGER_WINDOW.afterDepartureMs) },
      ...(guard.user.role !== "SUPER_ADMIN" ? {
        OR: [
          { busId: { in: guard.user.assignedBusIds } },
          { conductors: { some: { conductorId: guard.user.id } } },
        ],
      } : {}),
    },
    select: {
      id: true,
      departureTime: true,
      bus: { select: { busNumber: true, routePoints: { orderBy: { order: "asc" }, select: { id: true, type: true, name: true, city: true, distanceFromStartKm: true, time: true } } } },
      route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
      bookings: {
        where: { status: { in: ["CONFIRMED", "BOARDED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } }, bookingCode: { not: null } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          bookingCode: true,
          status: true,
          boardedAt: true,
          totalAmount: true,
          pickupSnapshot: true,
          dropSnapshot: true,
          passengerInfo: true,
          user: { select: { name: true, phone: true } },
          seats: { select: { seatNumber: true } },
          priceBreakdown: { select: { seatNumber: true, seatType: true, baseFare: true, addOn: true, total: true, fromKm: true, toKm: true } },
        },
      },
    },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found or not assigned to this conductor." }, { status: 404 });

  const stopEvents = trip.bus.routePoints.map((stop) => {
    const distance = Number(stop.distanceFromStartKm);
    const rows = trip.bookings.flatMap((booking) => booking.priceBreakdown.map((seat) => ({ booking, seat, from: seat.fromKm === null ? 0 : Number(seat.fromKm), to: seat.toKm === null ? 1_000_000_000 : Number(seat.toKm) })));
    const boards = rows.filter((row) => row.from === distance).map(({ booking, seat }) => ({ passengerName: booking.user.name, seatNumber: seat.seatNumber, dropPoint: (booking.dropSnapshot as { name?: string } | null)?.name ?? "Route end" }));
    const getsOff = rows.filter((row) => row.to === distance).map(({ booking, seat }) => ({ passengerName: booking.user.name, seatNumber: seat.seatNumber, pickupPoint: (booking.pickupSnapshot as { name?: string } | null)?.name ?? "Route start" }));
    const freeSeats = [...new Set(rows.filter((row) => row.to === distance && !rows.some((other) => other.seat.seatNumber === row.seat.seatNumber && other.from <= distance && other.to > distance)).map((row) => row.seat.seatNumber))];
    return { id: stop.id, name: stop.name, city: stop.city, time: stop.time, distanceFromStartKm: distance, boards, getsOff, freeSeats };
  });

  return NextResponse.json({
    trip: {
      id: trip.id,
      departureTime: trip.departureTime,
      bus: trip.bus,
      route: trip.route,
      stops: stopEvents,
    },
    bookings: trip.bookings.map((booking) => {
      const saved = booking.passengerInfo as { seatNumbers?: unknown } | null;
      const seatNumbers = booking.seats.length
        ? booking.seats.map((seat) => seat.seatNumber)
        : Array.isArray(saved?.seatNumbers) ? saved.seatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
      return {
        bookingId: booking.id,
        ticketCode: booking.bookingCode,
        passengerName: booking.user.name,
        phone: booking.user.phone,
        seats: seatNumbers.map((seatNumber) => {
          const price = booking.priceBreakdown.find((item) => item.seatNumber === seatNumber);
          return {
            seatNumber,
            ...(price ? { seatType: price.seatType, amount: Number(price.total) } : {}),
          };
        }),
        amountPaid: Number(booking.totalAmount),
        status: booking.status,
        boardedAt: booking.boardedAt,
        boardingStatus: booking.boardedAt ? "Boarded" : "Not boarded",
      };
    }),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
