import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { CONDUCTOR_PASSENGER_WINDOW } from "@/lib/todaysPassengers";
import { conductorBusinessDate } from "@/lib/conductorDate";
import { logConductorTripCounts } from "@/lib/conductorTripDiagnostics";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
});

export async function GET(req: NextRequest) {
  const guard = await isConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const requestedDate = new URL(req.url).searchParams.get("date") ?? conductorBusinessDate();
  const parsedDate = dateSchema.safeParse(requestedDate);
  if (!parsedDate.success) return NextResponse.json({ error: "date must be a valid YYYY-MM-DD date." }, { status: 400 });
  const start = new Date(`${parsedDate.data}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const now = new Date();

  const trips = await prisma.trip.findMany({
    where: {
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
      arrivalTime: true,
      travelDate: true,
      bus: { select: { busNumber: true, totalSeats: true } },
      route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
      seats: { select: { seatNumber: true, status: true } },
      bookings: {
        where: { status: { in: ["CONFIRMED", "BOARDED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } }, bookingCode: { not: null } },
        select: {
          passengerInfo: true,
          seats: { select: { seatNumber: true } },
        },
      },
    },
    orderBy: { departureTime: "asc" },
  });

  logConductorTripCounts("/api/conductor/dashboard", guard.user.id, { conductorWindow: trips.length });

  const items = trips.map((trip) => ({
    id: trip.id,
    departureTime: trip.departureTime,
    arrivalTime: trip.arrivalTime,
    travelDate: trip.travelDate,
    bus: trip.bus,
    route: trip.route,
    bookedSeats: trip.bookings.reduce((count, booking) => {
      if (booking.seats.length) return count + booking.seats.length;
      const saved = booking.passengerInfo as { seatNumbers?: unknown } | null;
      return count + (Array.isArray(saved?.seatNumbers) ? saved.seatNumbers.length : 0);
    }, 0),
    totalSeats: trip.bus.totalSeats || trip.seats.length,
  }));
  return NextResponse.json({
    date: parsedDate.data,
    tripCount: items.length,
    expectedPassengers: items.reduce((count, trip) => count + trip.bookedSeats, 0),
    trips: items,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
