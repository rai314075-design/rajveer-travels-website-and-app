import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { prisma } from "@/lib/prisma";
import { getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";
import { logRedactedError } from "@rajveer/shared";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  const assignment = await prisma.tripConductor.findUnique({
    where: { tripId_conductorId: { tripId: params.id, conductorId: guard.user.id } },
    select: { trip: { select: { id: true, departureTime: true, arrivalTime: true, travelDate: true, fare: true, bus: { select: { busNumber: true, registrationNumber: true, type: true, operator: true, images: true, totalSeats: true } }, route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true, durationMins: true, distanceKm: true, stops: true } }, journeyState: { select: { status: true } }, seats: { select: { status: true } }, bookings: { where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } } } } },
  });
  if (!assignment) return NextResponse.json({ error: "Trip not found or not assigned to this conductor." }, { status: 404 });
  const trip = assignment.trip;
  const now = new Date();
  const window = getCheckingWindow(trip.departureTime);
  if (!window) logRedactedError(`Trip ${trip.id} has no valid departure date-time for ticket checking`, new Error("Invalid departure date-time"));
  return NextResponse.json({
    trip: {
      id: trip.id,
      departureTime: trip.departureTime,
      arrivalTime: trip.arrivalTime,
      travelDate: trip.travelDate,
      status: trip.journeyState?.status ?? "UPCOMING",
      bus: trip.bus,
      route: trip.route,
      bookedSeatCount: trip.seats.filter((seat) => seat.status === "BOOKED").length,
      totalSeatCount: trip.bus.totalSeats,
      bookingCount: trip.bookings.length,
      checking: { state: getCheckingWindowState(window, now), opensAt: window?.opensAt.toISOString() ?? null, closesAt: window?.closesAt.toISOString() ?? null },
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}
