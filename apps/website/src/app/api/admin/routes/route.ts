import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { z } from "zod";
import { ownedRouteWhere } from "@/lib/ownership";
import { writeAuditLog } from "@/lib/auditLog";
import { readRouteStops, RouteStopsSchema, syncRoutePointCompatibility, validateRouteStops } from "@/lib/routeStops";
export const dynamic = "force-dynamic";


const routeSchema = z.object({
  source: z.string().trim().min(2),
  destination: z.string().trim().min(2),
  pickupPoint: z.string().trim().max(200).optional().or(z.literal("")),
  dropPoint: z.string().trim().max(200).optional().or(z.literal("")),
  distanceKm: z.number().int().positive(),
  durationMins: z.number().int().positive(),
  stops: RouteStopsSchema.optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const routes = await prisma.route.findMany({
    where: { isActive: true, ...ownedRouteWhere(guard.user) },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      source: true,
      destination: true,
      pickupPoint: true,
      dropPoint: true,
      stops: true,
      distanceKm: true,
      durationMins: true,
      isActive: true,
      createdAt: true,
      _count: { select: { trips: { where: { isActive: true } } } },
    },
  });
  return NextResponse.json(routes.map(({ _count, stops, ...route }) => ({ ...route, stops: readRouteStops(stops, route.source, route.destination, route.distanceKm, route.pickupPoint, route.dropPoint), scheduledTripCount: _count.trips })));
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const body = await req.json();
  const parsed = routeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const stops = parsed.data.stops ?? [
    { name: parsed.data.source, point: parsed.data.pickupPoint?.trim() || parsed.data.source, distanceFromSource: 0, fare: 1, order: 0 },
    { name: parsed.data.destination, point: parsed.data.dropPoint?.trim() || parsed.data.destination, distanceFromSource: parsed.data.distanceKm, fare: 799, order: 1 },
  ];
  const stopsError = validateRouteStops(stops, parsed.data.source, parsed.data.destination, parsed.data.distanceKm);
  if (stopsError) return NextResponse.json({ error: stopsError }, { status: 400 });

  const route = await prisma.route.create({
    data: {
      ...parsed.data,
      stops: stops as unknown as import("@prisma/client").Prisma.InputJsonValue,
      ownerId: guard.user.id,
      pickupPoint: parsed.data.pickupPoint?.trim() || undefined,
      dropPoint: parsed.data.dropPoint?.trim() || undefined,
    },
    select: {
      id: true,
      source: true,
      destination: true,
      pickupPoint: true,
      dropPoint: true,
      distanceKm: true,
      durationMins: true,
      isActive: true,
      createdAt: true,
    },
  });
  await prisma.$transaction((tx) => syncRoutePointCompatibility(tx, route.id, stops));
  return NextResponse.json(route, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const routeId = new URL(req.url).searchParams.get("id");
  if (!routeId) return NextResponse.json({ error: "Route id is required" }, { status: 400 });

  const route = await prisma.route.findFirst({ where: { id: routeId, ...ownedRouteWhere(guard.user) }, select: { id: true, ownerId: true } });
  if (!route) return NextResponse.json({ error: "Route not found" }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.route.update({ where: { id: routeId }, data: { isActive: false } });
    await writeAuditLog(tx, { actorId: guard.user.id, action: "ROUTE_DELETED", targetId: routeId, before: { ownerId: route.ownerId }, after: { isActive: false } });
  });
  return NextResponse.json({ success: true });
}
