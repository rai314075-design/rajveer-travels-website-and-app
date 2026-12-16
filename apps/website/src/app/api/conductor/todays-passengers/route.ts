import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { auditPassengerListLoad, currentIstDate, loadTodaysPassengers, passengerQuerySchema } from "@/lib/todaysPassengers";
import { passengerConductorListLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await isConductor(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });
  const limit = await passengerConductorListLimiter.limit(auth.user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const parsed = passengerQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.date && parsed.data.date !== currentIstDate()) return NextResponse.json({ error: "Only trips in the current conductor window are available." }, { status: 400 });
  try {
    const actor = { id: auth.user.id, role: auth.user.role, assignedBusIds: auth.user.assignedBusIds };
    const result = await loadTodaysPassengers({ actor, query: parsed.data, window: { now: new Date() } });
    if (parsed.data.tripId && !result.trips.some((trip) => trip.id === parsed.data.tripId)) return NextResponse.json({ error: "Trip not found or outside the conductor window." }, { status: 404 });
    await auditPassengerListLoad({ request, actor, date: currentIstDate(), scope: parsed.data });
    const filterBuses = await prisma.bus.findMany({ where: { id: { in: auth.user.assignedBusIds }, isActive: true }, orderBy: { busNumber: "asc" }, select: { id: true, busNumber: true } });
    return NextResponse.json({ ...result, filters: { buses: filterBuses } }, { headers: { "Cache-Control": "private, no-store", ...limit.headers } });
  } catch (error) {
    logRedactedError("Could not load conductor passenger list", error);
    return NextResponse.json({ error: "Could not load passengers." }, { status: 500 });
  }
}
