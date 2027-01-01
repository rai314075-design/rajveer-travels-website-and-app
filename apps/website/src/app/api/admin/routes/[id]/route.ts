import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedRouteWhere } from "@/lib/ownership";
import { writeAuditLog } from "@/lib/auditLog";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { RouteStopsSchema, syncRoutePointCompatibility, validateRouteStops } from "@/lib/routeStops";
import { calculateMinPrice } from "@/lib/calculateFare";
import { isValidRecordId } from "@/lib/recordId";
import { logRedactedError } from "@rajveer/shared";

const updateSchema = z.object({ distanceKm: z.number().int().positive(), stops: RouteStopsSchema });

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid route ID" }, { status: 400 });
  const limited = await adminLimiter.limit(guard.user.id);
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const route = await tx.route.findFirst({ where: { id: params.id, ...ownedRouteWhere(guard.user) } });
      if (!route) return { kind: "missing" as const };
      const invalid = validateRouteStops(parsed.data.stops, route.source, route.destination, parsed.data.distanceKm);
      if (invalid) return { kind: "invalid" as const, error: invalid };
      const bookedTrips = await tx.booking.count({ where: { trip: { routeId: route.id } } });
      if (bookedTrips) return { kind: "bookings" as const };

      const updated = await tx.route.update({
        where: { id: route.id },
        data: { distanceKm: parsed.data.distanceKm, stops: parsed.data.stops as unknown as Prisma.InputJsonValue },
      });
      await syncRoutePointCompatibility(tx, route.id, parsed.data.stops);
      const buses = await tx.bus.findMany({
        where: { OR: [{ routeId: route.id }, { trips: { some: { routeId: route.id } } }] },
        include: { routePoints: true, specialFares: true },
      });
      for (const bus of buses) {
        const trips = await tx.trip.findMany({
          where: { busId: bus.id, routeId: route.id },
          select: { id: true, fare: true, vehicle: { select: { seatTemplates: { select: { type: true } } } } },
        });
        for (const trip of trips) {
          const minPrice = await calculateMinPrice({ ...trip, bus, route: { stops: parsed.data.stops } });
          await tx.trip.update({ where: { id: trip.id }, data: { minPrice } });
        }
      }
      await writeAuditLog(tx, { actorId: guard.user.id, action: "ROUTE_STOPS_UPDATED", targetId: route.id, before: { distanceKm: route.distanceKm, stops: route.stops }, after: { distanceKm: updated.distanceKm, stops: parsed.data.stops } });
      return { kind: "updated" as const, route: updated };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "missing") return NextResponse.json({ error: "Route not found." }, { status: 404 });
    if (result.kind === "invalid") return NextResponse.json({ error: result.error }, { status: 400 });
    if (result.kind === "bookings") return NextResponse.json({ error: "Stops cannot be changed after bookings exist on this route." }, { status: 409 });
    const response = NextResponse.json({ id: result.route.id, stops: result.route.stops, distanceKm: result.route.distanceKm });
    Object.entries(limited.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    logRedactedError("Could not save route stops", error);
    return NextResponse.json({ error: "Could not save route stops." }, { status: 500 });
  }
}
