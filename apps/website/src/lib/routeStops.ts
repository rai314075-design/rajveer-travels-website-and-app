import { z } from "zod";
import type { Prisma } from "@prisma/client";

export const RouteStopSchema = z.object({
  name: z.string().trim().min(1).max(120),
  point: z.string().trim().min(1).max(200),
  distanceFromSource: z.number().finite().nonnegative(),
  distanceKm: z.number().finite().nonnegative().optional(),
  fare: z.number().finite().nonnegative(),
  seatFare: z.number().finite().nonnegative().optional(),
  sleeperFare: z.number().finite().nonnegative().optional(),
  order: z.number().int().nonnegative(),
});
// The route is stored as JSON and should not have an arbitrary admin stop cap.
export const RouteStopsSchema = z.array(RouteStopSchema).min(2);
export type RouteStop = z.infer<typeof RouteStopSchema>;
const LegacyRouteStopsSchema = z.array(z.object({
  name: z.string(), point: z.string(), distanceFromSource: z.number(), order: z.number().int().nonnegative(),
  fare: z.number().positive().optional(), distanceKm: z.number().nonnegative().optional(),
}));

const hasAtMostTwoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;

export function validateRouteStops(stops: RouteStop[], source: string, destination: string, distanceKm: number): string | null {
  const hasSeatTypePrices = stops.some((stop) => stop.seatFare !== undefined || stop.sleeperFare !== undefined);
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
    if (!Number.isFinite(stop.fare) || stop.fare < 0 || (!hasSeatTypePrices && stop.fare === 0)) return `Enter a valid fare for ${stop.name || `stop ${index + 1}`}.`;
    if (hasSeatTypePrices) {
      if (stop.seatFare === undefined || stop.sleeperFare === undefined) return `Enter both seat and sleeper prices for ${stop.name}.`;
      if (!hasAtMostTwoDecimals(stop.seatFare) || !hasAtMostTwoDecimals(stop.sleeperFare)) return `Prices for ${stop.name} must have at most 2 decimals.`;
      if (stop.fare !== stop.seatFare) return `The compatibility fare for ${stop.name} must match its seat price.`;
      if (index === 0 && (stop.seatFare !== 0 || stop.sleeperFare !== 0)) return "The origin seat and sleeper prices must both be 0.";
      if (index > 0) {
        const previous = stops[index - 1];
        if (stop.seatFare <= previous.seatFare!) return `Seat price at ${stop.name} must be higher than the previous stop.`;
        if (stop.sleeperFare <= previous.sleeperFare!) return `Sleeper price at ${stop.name} must be higher than the previous stop.`;
      }
    } else if (index > 0 && stop.fare <= stops[index - 1].fare) {
      return "Stop fares must increase strictly in stop order.";
    }
  }
  return null;
}

export function readRouteStops(value: Prisma.JsonValue, source: string, destination: string, distanceKm: number, pickupPoint?: string | null, dropPoint?: string | null): RouteStop[] {
  const parsed = RouteStopsSchema.safeParse(value);
  if (parsed.success && !validateRouteStops(parsed.data, source, destination, distanceKm)) return parsed.data;
  const legacy = LegacyRouteStopsSchema.safeParse(value);
  if (legacy.success && legacy.data.length >= 2) {
    const normalized = legacy.data.map((stop, index) => ({ ...stop, fare: stop.fare ?? (index === 0 ? 1 : 799 * index) }));
    if (!validateRouteStops(normalized, source, destination, distanceKm)) return normalized;
  }
  return [
    { name: source, point: pickupPoint?.trim() || source, distanceFromSource: 0, fare: 1, order: 0 },
    { name: destination, point: dropPoint?.trim() || destination, distanceFromSource: distanceKm, fare: 799, order: 1 },
  ];
}

export async function syncRoutePointCompatibility(tx: Prisma.TransactionClient, routeId: string, stops: RouteStop[]) {
  // A bus can be connected to a route by a scheduled Trip even when the
  // optional legacy Bus.routeId field is empty or points elsewhere.
  const buses = await tx.bus.findMany({
    where: { OR: [{ routeId }, { trips: { some: { routeId } } }] },
    select: { id: true },
  });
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
    const previousDistance = stop.order > 0 ? stops[stop.order - 1]?.distanceFromSource ?? 0 : 0;
    const data = { type, name: stop.point, city: stop.name, distanceFromStartKm: stop.distanceFromSource, distanceKm: stop.distanceFromSource - previousDistance, fare: stop.fare, order: stop.order };
    const saved = match
      ? await tx.routePoint.update({ where: { id: match.id }, data })
      : await tx.routePoint.create({ data: { ...data, busId } });
    usedIds.add(saved.id);
  }
  await tx.routePoint.deleteMany({ where: { busId, id: { notIn: [...usedIds] } } });
}
