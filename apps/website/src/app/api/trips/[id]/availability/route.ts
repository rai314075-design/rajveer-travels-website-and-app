import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { tripInfoLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { isValidRecordId } from "@/lib/recordId";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view seat availability." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const limit = await tripInfoLimiter.limit();
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const trip = await prisma.trip.findUnique({
    where: { id: params.id },
    include: {
      bus: { include: { routePoints: { orderBy: { order: "asc" }, select: { id: true, type: true, name: true, city: true, distanceFromStartKm: true, time: true } } } },
      vehicle: { include: { seatTemplates: { orderBy: { seatNumber: "asc" }, select: { seatNumber: true } } } },
      seats: { select: { seatNumber: true } },
    },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  const anchors = new Map<string, typeof trip.bus.routePoints[number]>();
  for (const point of trip.bus.routePoints) if (!anchors.has(point.city.trim().toLocaleLowerCase())) anchors.set(point.city.trim().toLocaleLowerCase(), point);
  const stops = [...anchors.values()];
  const seatNumbers = [...new Set((trip.vehicle?.seatTemplates.map((seat) => seat.seatNumber) ?? trip.seats.map((seat) => seat.seatNumber)))];
  const stretches = await Promise.all(stops.slice(0, -1).map(async (from, index) => {
    const to = stops[index + 1];
    const fromKm = Number(from.distanceFromStartKm);
    const toKm = Number(to.distanceFromStartKm);
    const freeSeatNumbers = toKm > fromKm
      ? (await Promise.all(seatNumbers.map(async (seatNumber) => await isSeatAvailable(trip.id, seatNumber, fromKm, toKm) ? seatNumber : null))).filter((seat): seat is string => seat !== null)
      : [];
    return { from: { name: from.name, city: from.city, time: from.time }, to: { name: to.name, city: to.city, time: to.time }, fromKm, toKm, freeSeatNumbers };
  }));
  return NextResponse.json({ tripId: trip.id, stops: stops.map(({ id: _id, name, city, time }) => ({ name, city, time })), stretches }, { headers: { "Cache-Control": "private, no-store" } });
}
