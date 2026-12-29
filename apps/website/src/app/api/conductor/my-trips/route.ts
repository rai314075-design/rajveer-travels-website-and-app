import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { prisma } from "@/lib/prisma";
import { getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";
import { logRedactedError } from "@rajveer/shared";

export async function GET(request: NextRequest) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  const assignments = await prisma.tripConductor.findMany({
    where: { conductorId: guard.user.id, trip: { isActive: true, deletedAt: null, bus: { deletedAt: null } } },
    select: { trip: { select: { id: true, departureTime: true, arrivalTime: true, travelDate: true, isActive: true, bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } }, journeyState: { select: { status: true } }, bookings: { where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } } } } },
    orderBy: { trip: { departureTime: "asc" } },
  });
  const now = new Date();
  const trips = assignments.map(({ trip }) => {
    const window = getCheckingWindow(trip.departureTime);
    if (!window) logRedactedError(`Trip ${trip.id} has no valid departure date-time for ticket checking`, new Error("Invalid departure date-time"));
    return {
      id: trip.id,
      departureTime: trip.departureTime,
      arrivalTime: trip.arrivalTime,
      travelDate: trip.travelDate,
      active: trip.isActive,
      status: trip.journeyState?.status ?? (trip.arrivalTime.getTime() < now.getTime() ? "COMPLETED" : "UPCOMING"),
      bus: trip.bus,
      route: trip.route,
      bookingCount: trip.bookings.length,
      checking: { state: getCheckingWindowState(window, now), opensAt: window?.opensAt.toISOString() ?? null, closesAt: window?.closesAt.toISOString() ?? null },
    };
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return NextResponse.json({ totalCount: trips.length, today, trips }, { headers: { "Cache-Control": "private, no-store" } });
}
