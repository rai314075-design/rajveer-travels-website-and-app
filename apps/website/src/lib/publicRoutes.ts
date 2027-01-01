import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { readRouteStops } from "@/lib/routeStops";
import { placeSlug, routeSlug, type PlaceCandidate } from "@/lib/placeMatching";
import { createPerfTiming } from "@/lib/perfTiming";

export const getPublicRouteData = unstable_cache(async () => {
  const perf = createPerfTiming("public route data");
  const now = new Date();
  const routes = await perf.db("route.findMany", () => prisma.route.findMany({
    where: { isActive: true },
    select: {
      id: true, source: true, destination: true, stops: true, distanceKm: true, durationMins: true, pickupPoint: true, dropPoint: true,
      trips: { where: { isActive: true, deletedAt: null, departureTime: { gt: now }, bus: { isActive: true, deletedAt: null } }, select: {
        id: true, departureTime: true, arrivalTime: true, fare: true, baseFare: true, minPrice: true,
        seats: { where: { status: "AVAILABLE" }, select: { id: true } },
        bus: { select: { operator: true, busNumber: true, type: true, amenities: true, hasWifi: true, hasChargingPoints: true, routePoints: { orderBy: { order: "asc" }, select: { id: true, name: true, city: true, type: true, time: true, order: true, distanceFromStartKm: true, fare: true } } } },
        vehicle: { select: { seatTemplates: { select: { type: true } } } },
      },
    },
    },
    orderBy: [{ source: "asc" }, { destination: "asc" }],
  }));
  perf.finish();
  return routes.map((route) => {
    const orderedStops = readRouteStops(route.stops, route.source, route.destination, route.distanceKm, route.pickupPoint, route.dropPoint);
    return {
      ...route,
      orderedStops,
      trips: route.trips.map((trip) => ({
        ...trip, departureTime: trip.departureTime.toISOString(), arrivalTime: trip.arrivalTime.toISOString(),
        fare: Number(trip.fare), baseFare: Number(trip.baseFare), minPrice: trip.minPrice === null ? null : Number(trip.minPrice),
        route: { stops: orderedStops },
        bus: { ...trip.bus, routePoints: trip.bus.routePoints.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), fare: point.fare === null ? null : Number(point.fare) })) },
      })),
    };
  });
}, ["public-route-data-v3-stop-seat-sleeper-prices"], { revalidate: 60 });

export type PublicRoute = Awaited<ReturnType<typeof getPublicRouteData>>[number];

export function routePlaces(routes: PublicRoute[]): PlaceCandidate[] {
  const result = new Map<string, PlaceCandidate>();
  for (const route of routes) {
    const stops = route.orderedStops;
    for (const stop of stops) {
      const city = stop.name;
      const cityCandidate = { type: "city" as const, name: city, city, slug: placeSlug(city) };
      result.set(`city:${placeSlug(city)}`, cityCandidate);
      if (placeSlug(stop.point) && placeSlug(stop.point) !== placeSlug(city)) {
        const pointCandidate = { type: "point" as const, name: stop.point, city, slug: placeSlug(stop.point) };
        result.set(`point:${placeSlug(stop.point)}:${placeSlug(city)}`, pointCandidate);
      }
      for (const trip of route.trips) for (const point of trip.bus.routePoints) {
        if (point.city.trim().toLocaleLowerCase() !== city.trim().toLocaleLowerCase() || (point.type !== "PICKUP" && point.type !== "DROP")) continue;
        const candidate = { type: "point" as const, name: point.name, city, slug: placeSlug(point.name) };
        result.set(`point:${placeSlug(point.name)}:${placeSlug(city)}`, candidate);
      }
    }
  }
  return [...result.values()];
}

export function routeCanonicalSlug(route: Pick<PublicRoute, "source" | "destination">) {
  return routeSlug(route.source, route.destination);
}

export function routePointFor(route: PublicRoute, query: string, type: "PICKUP" | "DROP") {
  const points = route.trips.flatMap((trip) => trip.bus.routePoints.filter((point) => point.type === type));
  const normalized = query.trim().toLocaleLowerCase();
  return points.find((point) => point.name.trim().toLocaleLowerCase() === normalized)
    ?? points.find((point) => point.city.trim().toLocaleLowerCase() === normalized)
    ?? null;
}
