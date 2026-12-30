import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { prisma } from "@/lib/prisma";
import { getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";
import { logRedactedError } from "@rajveer/shared";
import { logConductorTripCounts } from "@/lib/conductorTripDiagnostics";

export async function GET(request: NextRequest) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  const assignments = await prisma.trip.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      bus: { isActive: true, deletedAt: null },
      OR: [
        { busId: { in: guard.user.assignedBusIds } },
        { conductors: { some: { conductorId: guard.user.id } } },
      ],
    },
    select: { id: true, departureTime: true, arrivalTime: true, travelDate: true, isActive: true, bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } }, journeyState: { select: { status: true } }, bookings: { where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } } },
    orderBy: { departureTime: "asc" },
  });
  const now = new Date();
  const trips = assignments.map((trip) => {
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
  const departureDateInIndia = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const groupCounts = { Upcoming: 0, Today: 0, Completed: 0, Unbucketed: 0 };
  for (const trip of trips) {
    if (trip.status === "COMPLETED" || trip.arrivalTime.getTime() < now.getTime()) groupCounts.Completed += 1;
    else {
      const departureDate = departureDateInIndia(trip.departureTime);
      if (departureDate > today) groupCounts.Upcoming += 1;
      else if (departureDate === today) groupCounts.Today += 1;
      else groupCounts.Unbucketed += 1;
    }
  }
  logConductorTripCounts("/api/conductor/my-trips", guard.user.id, { total: trips.length, ...groupCounts });
  return NextResponse.json({ totalCount: trips.length, today, trips }, { headers: { "Cache-Control": "private, no-store" } });
}
