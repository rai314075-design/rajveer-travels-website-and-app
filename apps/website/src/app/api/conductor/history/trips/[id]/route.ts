import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { getHandledTrip } from "@/lib/conductorHistory";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  if (!await getHandledTrip(guard.user.id, params.id)) return NextResponse.json({ error: "Trip not found in your history." }, { status: 404 });
  const trip = await prisma.trip.findUnique({
    where: { id: params.id },
    select: { id: true, departureTime: true, arrivalTime: true, travelDate: true, fare: true, bus: { select: { busNumber: true, registrationNumber: true, type: true, operator: true, images: true, totalSeats: true } }, route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true, durationMins: true, distanceKm: true, stops: true } }, journeyState: { select: { status: true } }, seats: { select: { status: true } }, bookings: { where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } } },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found in your history." }, { status: 404 });
  return NextResponse.json({ trip: { id: trip.id, departureTime: trip.departureTime, arrivalTime: trip.arrivalTime, travelDate: trip.travelDate, status: trip.journeyState?.status ?? "COMPLETED", bus: trip.bus, route: trip.route, bookedSeatCount: trip.seats.filter((seat) => seat.status === "BOOKED").length, totalSeatCount: trip.bus.totalSeats, bookingCount: trip.bookings.length } }, { headers: { "Cache-Control": "private, no-store" } });
}
