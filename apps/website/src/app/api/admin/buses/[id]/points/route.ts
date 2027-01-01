import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeAuditLog } from "@/lib/auditLog";
import { calculateMinPrice } from "@/lib/calculateFare";
import { isValidRecordId } from "@/lib/recordId";

const point = z.object({ id: z.string().optional(), type: z.enum(["PICKUP", "DROP"]), name: z.string().trim().min(1).max(120), city: z.string().trim().min(1).max(120), address: z.string().trim().max(300).nullable().optional(), distanceFromStartKm: z.number().nonnegative(), distanceKm: z.number().nonnegative().nullable().optional(), fare: z.number().positive().optional(), time: z.string().max(80).nullable().optional(), phone: z.string().trim().max(30).nullable().optional(), order: z.number().int().nonnegative() });
const schema = z.object({ points: z.array(point), pricePerKm: z.number().positive(), minimumFare: z.number().positive(), seaterAddOn: z.number().min(0).default(0), sleeperAddOn: z.number().min(0).default(0), roundingRule: z.enum(["1", "5", "10"]), feeConfig: z.object({ percentage: z.number().min(0).optional(), fixed: z.number().min(0).optional() }).optional(), specialFares: z.array(z.object({ pickupPointId: z.string(), dropPointId: z.string(), price: z.number().positive() })) });

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });
  const bus = await prisma.bus.findFirst({ where: { id: params.id, ...(guard.user.role === "SUPER_ADMIN" ? {} : { ownerId: guard.user.id }) }, include: { routePoints: { orderBy: [{ type: "asc" }, { order: "asc" }] }, specialFares: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  return NextResponse.json({ ...bus, routePoints: bus.routePoints.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), distanceKm: point.distanceKm === null ? null : Number(point.distanceKm), fare: Number(point.fare) })) });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const bus = await prisma.bus.findFirst({ where: { id: params.id, ...(guard.user.role === "SUPER_ADMIN" ? {} : { ownerId: guard.user.id }) }, include: { routePoints: true, specialFares: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  const ids = new Set(parsed.data.points.flatMap((p) => p.id ? [p.id] : []));
  if ([...ids].some((id) => !bus.routePoints.some((p) => p.id === id))) return NextResponse.json({ error: "Invalid point id" }, { status: 400 });
  if (parsed.data.specialFares.some((f) => !ids.has(f.pickupPointId) || !ids.has(f.dropPointId))) return NextResponse.json({ error: "Special fares must reference saved points" }, { status: 400 });
  const pointsWithFare = parsed.data.points.map((p) => ({ ...p, fare: p.fare ?? (p.order === 0 ? 1 : 799 * p.order) }));
  const faresByOrder = new Map<number, number>();
  let previousFare: number | undefined;
  for (const p of [...pointsWithFare].sort((a, b) => a.order - b.order)) {
    const sameOrderFare = faresByOrder.get(p.order);
    if (sameOrderFare !== undefined && sameOrderFare !== p.fare) return NextResponse.json({ error: "Pickup and drop points at the same stop must use the same fare." }, { status: 400 });
    if (sameOrderFare === undefined && previousFare !== undefined && p.fare <= previousFare) return NextResponse.json({ error: "Stop fares must increase strictly in stop order." }, { status: 400 });
    faresByOrder.set(p.order, p.fare);
    previousFare = p.fare;
  }
  if (guard.user.role !== "SUPER_ADMIN" && parsed.data.feeConfig) return NextResponse.json({ error: "Only the super admin can edit fees" }, { status: 403 });
  const saved = await prisma.$transaction(async (tx) => {
    const records = [];
    for (const [i, p] of pointsWithFare.entries()) {
      const data = { type: p.type, name: p.name, city: p.city, address: p.address || null, distanceFromStartKm: p.distanceFromStartKm, distanceKm: p.distanceKm ?? null, fare: p.fare, time: p.time || null, phone: p.phone || null, order: p.order };
      records.push(p.id ? await tx.routePoint.update({ where: { id: p.id }, data }) : await tx.routePoint.create({ data: { ...data, busId: bus.id } }));
    }
    await tx.routePoint.deleteMany({ where: { busId: bus.id, id: { notIn: records.map((p) => p.id) } } });
    await tx.specialFare.deleteMany({ where: { busId: bus.id } });
    await tx.bus.update({ where: { id: bus.id }, data: { pricePerKm: parsed.data.pricePerKm, minimumFare: parsed.data.minimumFare, seaterAddOn: parsed.data.seaterAddOn, sleeperAddOn: parsed.data.sleeperAddOn, roundingRule: parsed.data.roundingRule, ...(guard.user.role === "SUPER_ADMIN" ? { feeConfig: parsed.data.feeConfig ?? {} } : {}) } });
    const currentBus = await tx.bus.findUniqueOrThrow({ where: { id: bus.id }, include: { routePoints: true, specialFares: true } });
    for (const f of parsed.data.specialFares) await tx.specialFare.create({ data: { ...f, busId: bus.id } });
    const updatedBus = { ...currentBus, routePoints: records, specialFares: parsed.data.specialFares };
    const trips = await tx.trip.findMany({
      where: { busId: bus.id },
      select: {
        id: true,
        fare: true,
        route: { select: { stops: true } },
        vehicle: { select: { seatTemplates: { select: { type: true } } } },
      },
    });
    for (const trip of trips) {
      const minPrice = await calculateMinPrice({ ...trip, bus: updatedBus });
      await tx.trip.update({ where: { id: trip.id }, data: { minPrice } });
    }
    return records;
  });
  await prisma.$transaction((tx) => writeAuditLog(tx, { actorId: guard.user.id, action: "BUS_ROUTE_POINTS_AND_PRICING_UPDATED", targetId: bus.id, before: { pricePerKm: bus.pricePerKm?.toString() ?? null, minimumFare: bus.minimumFare?.toString() ?? null, routePoints: bus.routePoints.length, specialFares: bus.specialFares.length }, after: { pricePerKm: parsed.data.pricePerKm, minimumFare: parsed.data.minimumFare, routePoints: saved.length, specialFares: parsed.data.specialFares.length } }));
  return NextResponse.json({ points: saved.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), distanceKm: point.distanceKm === null ? null : Number(point.distanceKm), fare: Number(point.fare) })), success: true });
}
