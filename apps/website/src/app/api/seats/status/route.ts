import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSeatBlockersByNumber, seatIntervalsOverlap } from "@/lib/isSeatAvailable";
import { getCustomSession } from "@/lib/session";
import { tripInfoLimiter, RateLimiter } from "@/lib/rate-limiter";
import { createPerfTiming } from "@/lib/perfTiming";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Log in to view seat availability." }, { status: 401 });
  const rateLimit = await tripInfoLimiter.limit(sessionUser.id);
  if (!rateLimit.success) return RateLimiter.createRateLimitResponse(rateLimit);
  const { searchParams } = new URL(req.url);
  const tripId = searchParams.get("tripId");
  if (!tripId) return NextResponse.json({ error: "Missing tripId query parameter" }, { status: 400 });
  const fromText = searchParams.get("fromKm");
  const toText = searchParams.get("toKm");
  if ((fromText && !toText) || (!fromText && toText)) return NextResponse.json({ error: "fromKm and toKm must be provided together" }, { status: 400 });
  const fromKm = fromText === null ? 0 : Number(fromText);
  const toKm = toText === null ? 1_000_000_000 : Number(toText);
  if (!Number.isFinite(fromKm) || !Number.isFinite(toKm) || toKm <= fromKm) return NextResponse.json({ error: "Invalid route stretch" }, { status: 400 });
  const perf = createPerfTiming("/api/seats/status");
  const [trip, templates] = await Promise.all([
    perf.db("trip.findUnique", () => prisma.trip.findUnique({ where: { id: tripId }, select: { id: true, fare: true, bus: { select: { routePoints: { orderBy: { order: "asc" }, select: { name: true, city: true, distanceFromStartKm: true } } } }, seats: { select: { seatNumber: true, lockedUntil: true } } } })),
    perf.db("seatTemplate.findMany", () => prisma.seatTemplate.findMany({ where: { vehicle: { trips: { some: { id: tripId } } } }, select: { id: true, seatNumber: true, type: true, deck: true, rowSpan: true, colSpan: true, xPosition: true, yPosition: true }, orderBy: [{ deck: "asc" }, { yPosition: "asc" }, { xPosition: "asc" }] })),
  ]);
  if (!trip) { perf.finish(); return NextResponse.json({ error: "Trip not found" }, { status: 404 }); }
  const legacySeatMap = new Map(trip.seats.map((seat) => [seat.seatNumber, seat]));
  const now = new Date();
  const blockersBySeat = await perf.db("seat blockers (batched)", () => getSeatBlockersByNumber(tripId, templates.map((seat) => seat.seatNumber), { now }));
  const seats = [];
  for (const seat of templates) {
    const blockers = blockersBySeat.get(seat.seatNumber) ?? [];
    const overlapping = blockers.filter((blocker) => seatIntervalsOverlap(blocker.fromKm, blocker.toKm, fromKm, toKm));
    const available = overlapping.length === 0;
    const held = overlapping.filter((blocker) => blocker.kind === "HELD");
    const booked = overlapping.filter((blocker) => blocker.kind === "BOOKED");
    const spans = booked.map((blocker) => ({ from: Math.max(fromKm, blocker.fromKm ?? fromKm), to: Math.min(toKm, blocker.toKm ?? toKm) })).sort((a, b) => a.from - b.from);
    let cursor = fromKm;
    for (const span of spans) if (span.from <= cursor) cursor = Math.max(cursor, span.to);
    const fullyBooked = cursor >= toKm;
    const state = held.length ? "HELD" : available ? "AVAILABLE" : booked.length && !fullyBooked ? "PARTIAL" : "BOOKED";
    const legacy = legacySeatMap.get(seat.seatNumber);
    seats.push({
      seatTemplateId: seat.id, seatNumber: seat.seatNumber, type: seat.type,
      deck: seat.deck, status: state === "AVAILABLE" ? "AVAILABLE" : state === "HELD" ? "LOCKED" : "BOOKED", availabilityState: state,
      blockedSegments: overlapping.map((blocker) => {
        const from = blocker.fromKm ?? (trip.bus.routePoints[0] ? Number(trip.bus.routePoints[0].distanceFromStartKm) : 0);
        const lastPoint = trip.bus.routePoints[trip.bus.routePoints.length - 1];
        const to = blocker.toKm ?? (lastPoint ? Number(lastPoint.distanceFromStartKm) : 1_000_000_000);
        const fromPoint = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) === from);
        const toPoint = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) === to);
        return { fromKm: from, toKm: to, fromName: fromPoint?.name ?? fromPoint?.city ?? "Route start", toName: toPoint?.name ?? toPoint?.city ?? "Route end", kind: blocker.kind, expiresAt: blocker.expiresAt?.toISOString() ?? null };
      }),
      lockedAt: null, lockedUntil: held.map((blocker) => blocker.expiresAt).filter((date): date is Date => Boolean(date)).sort((a, b) => a.getTime() - b.getTime())[0]?.toISOString() ?? legacy?.lockedUntil?.toISOString() ?? null,
      rowSpan: seat.rowSpan, colSpan: seat.colSpan, xPosition: seat.xPosition, yPosition: seat.yPosition,
    });
  }
  const availableSeats = seats.filter((seat) => seat.status === "AVAILABLE").length;
  perf.finish();
  return NextResponse.json({ tripId, seats, totalSeats: seats.length, availableSeats, remainingSeats: availableSeats }, { headers: { "Cache-Control": "private, no-store" } });
}
