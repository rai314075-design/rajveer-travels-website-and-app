import { z } from "zod";
import type { Prisma } from "@prisma/client";

export const RouteStopSchema = z.object({
  name: z.string().trim().min(1).max(120),
  point: z.string().trim().min(1).max(200),
  distanceFromSource: z.number().finite().nonnegative(),
  order: z.number().int().nonnegative(),
});
export const RouteStopsSchema = z.array(RouteStopSchema).min(2).max(100);
export type RouteStop = z.infer<typeof RouteStopSchema>;

export function validateRouteStops(stops: RouteStop[], source: string, destination: string, distanceKm: number): string | null {
  if (stops[0]?.name.trim().toLocaleLowerCase() !== source.trim().toLocaleLowerCase() || stops[0]?.distanceFromSource !== 0 || stops[0]?.order !== 0) {
    return "The source must be the first stop at 0 km.";
  }
  const last = stops[stops.length - 1];
  if (last.name.trim().toLocaleLowerCase() !== destination.trim().toLocaleLowerCase() || last.distanceFromSource !== distanceKm || last.order !== stops.length - 1) {
    return "The destination must be the last stop at the route's total distance.";
  }
  const names = new Set<string>();
  for (let index = 0; index < stops.length; index += 1) {
    const stop = stops[index];
    const name = stop.name.trim().toLocaleLowerCase();
    if (names.has(name)) return `Duplicate stop name: ${stop.name}`;
    names.add(name);
    if (stop.order !== index) return "Stop order must be consecutive, starting from 0.";
    if (index > 0 && stop.distanceFromSource <= stops[index - 1].distanceFromSource) return "Stop distances must increase strictly.";
  }
  return null;
}

export function readRouteStops(value: Prisma.JsonValue, source: string, destination: string, distanceKm: number, pickupPoint?: string | null, dropPoint?: string | null): RouteStop[] {
  const parsed = RouteStopsSchema.safeParse(value);
  if (parsed.success && !validateRouteStops(parsed.data, source, destination, distanceKm)) return parsed.data;
  return [
    { name: source, point: pickupPoint?.trim() || source, distanceFromSource: 0, order: 0 },
    { name: destination, point: dropPoint?.trim() || destination, distanceFromSource: distanceKm, order: 1 },
  ];
}

export async function syncRoutePointCompatibility(tx: Prisma.TransactionClient, routeId: string, stops: RouteStop[]) {
  const buses = await tx.bus.findMany({ where: { routeId }, select: { id: true } });
  for (const bus of buses) await syncBusRoutePoints(tx, bus.id, stops);
}

export async function syncBusRoutePoints(tx: Prisma.TransactionClient, busId: string, stops: RouteStop[]) {
  const existing = await tx.routePoint.findMany({ where: { busId }, orderBy: { order: "asc" } });
  const usedIds = new Set<string>();
  const desired = stops.flatMap((stop, index) => [
    ...(index < stops.length - 1 ? [{ stop, type: "PICKUP" }] : []),
    ...(index > 0 ? [{ stop, type: "DROP" }] : []),
  ]);
  for (const { stop, type } of desired) {
    const match = existing.find((point) => !usedIds.has(point.id) && point.type === type && point.city.trim().toLocaleLowerCase() === stop.name.trim().toLocaleLowerCase())
      ?? existing.find((point) => !usedIds.has(point.id) && point.type === type && point.order === stop.order);
    const data = { type, name: stop.point, city: stop.name, distanceFromStartKm: stop.distanceFromSource, order: stop.order };
    const saved = match
      ? await tx.routePoint.update({ where: { id: match.id }, data })
      : await tx.routePoint.create({ data: { ...data, busId } });
    usedIds.add(saved.id);
  }
  await tx.routePoint.deleteMany({ where: { busId, id: { notIn: [...usedIds] } } });
}
