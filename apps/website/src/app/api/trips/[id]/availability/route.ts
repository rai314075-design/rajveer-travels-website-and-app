import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { tripInfoLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getSeatAvailabilityByNumber } from "@/lib/isSeatAvailable";
import { isValidRecordId } from "@/lib/recordId";
import { getCustomSession } from "@/lib/session";
import { createPerfTiming } from "@/lib/perfTiming";

export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view seat availability." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const limit = await tripInfoLimiter.limit();
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const perf = createPerfTiming("/api/trips/[id]/availability");
  const trip = await perf.db("trip.findUnique", () => prisma.trip.findUnique({
    where: { id: params.id },
    include: {
      bus: { include: { routePoints: { orderBy: { order: "asc" }, select: { id: true, type: true, name: true, city: true, distanceFromStartKm: true, time: true } } } },
      vehicle: { include: { seatTemplates: { orderBy: { seatNumber: "asc" }, select: { seatNumber: true } } } },
      seats: { select: { seatNumber: true } },
    },
  }));
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  const anchors = new Map<string, typeof trip.bus.routePoints[number]>();
  for (const point of trip.bus.routePoints) if (!anchors.has(point.city.trim().toLocaleLowerCase())) anchors.set(point.city.trim().toLocaleLowerCase(), point);
  const stops = [...anchors.values()];
  const seatNumbers = [...new Set((trip.vehicle?.seatTemplates.map((seat) => seat.seatNumber) ?? trip.seats.map((seat) => seat.seatNumber)))];
  const stretches = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const from = stops[index];
    const to = stops[index + 1];
    const fromKm = Number(from.distanceFromStartKm);
    const toKm = Number(to.distanceFromStartKm);
    const availability = toKm > fromKm
      ? await getSeatAvailabilityByNumber(trip.id, seatNumbers, fromKm, toKm, undefined, perf.db)
      : new Map<string, boolean>();
    const freeSeatNumbers = seatNumbers.filter((seatNumber) => availability.get(seatNumber) === true);
    stretches.push({ from: { name: from.name, city: from.city, time: from.time }, to: { name: to.name, city: to.city, time: to.time }, fromKm, toKm, freeSeatNumbers });
  }
  perf.finish();
  return NextResponse.json({ tripId: trip.id, stops: stops.map(({ id: _id, name, city, time }) => ({ name, city, time })), stretches }, { headers: { "Cache-Control": "private, no-store" } });
}
