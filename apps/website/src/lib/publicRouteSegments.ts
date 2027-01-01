import type { PublicRoute } from "@/lib/publicRoutes";
import { placeMatchRank, placeSlug } from "@/lib/placeMatching";

export type PublicSegment = {
  route: PublicRoute;
  fromIndex: number;
  toIndex: number;
  from: string;
  to: string;
  fromPoint: string;
  toPoint: string;
  slug: string;
};

function pointNames(route: PublicRoute, order: number, type: "PICKUP" | "DROP") {
  return [...new Set(route.trips.flatMap((trip) => trip.bus.routePoints.filter((point) => point.order === order && point.type === type).map((point) => point.name)))];
}

function sideMatches(route: PublicRoute, index: number, query: string, type: "PICKUP" | "DROP") {
  const stop = route.orderedStops[index];
  return [stop.name, stop.point, ...pointNames(route, stop.order, type)].some((name) => placeSlug(name) === query || placeMatchRank(query.replace(/-/g, " "), name) === 0);
}

export function allPublicSegments(routes: PublicRoute[]): PublicSegment[] {
  const segments = new Map<string, PublicSegment>();
  for (const route of routes) {
    for (let fromIndex = 0; fromIndex < route.orderedStops.length - 1; fromIndex += 1) {
      for (let toIndex = fromIndex + 1; toIndex < route.orderedStops.length; toIndex += 1) {
        const from = route.orderedStops[fromIndex]; const to = route.orderedStops[toIndex];
        const segment = { route, fromIndex, toIndex, from: from.name, to: to.name, fromPoint: from.point, toPoint: to.point, slug: `${placeSlug(from.name)}-to-${placeSlug(to.name)}` };
        const current = segments.get(segment.slug);
        if (!current || route.trips.length > current.route.trips.length) segments.set(segment.slug, segment);
      }
    }
  }
  return [...segments.values()];
}

export function resolvePublicSegment(routes: PublicRoute[], rawSlug: string) {
  const normalizedSlug = rawSlug.toLocaleLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").replace(/muzarfarpur/g, "muzaffarpur");
  const separator = normalizedSlug.indexOf("-to-");
  if (separator <= 0) return null;
  const from = normalizedSlug.slice(0, separator); const to = normalizedSlug.slice(separator + 4);
  if (!from || !to) return null;
  for (const route of routes) {
    for (let fromIndex = 0; fromIndex < route.orderedStops.length - 1; fromIndex += 1) {
      if (!sideMatches(route, fromIndex, from, "PICKUP")) continue;
      for (let toIndex = fromIndex + 1; toIndex < route.orderedStops.length; toIndex += 1) {
        if (!sideMatches(route, toIndex, to, "DROP")) continue;
        const start = route.orderedStops[fromIndex]; const end = route.orderedStops[toIndex];
        return { route, fromIndex, toIndex, from: start.name, to: end.name, fromPoint: start.point, toPoint: end.point, slug: `${placeSlug(start.name)}-to-${placeSlug(end.name)}` } satisfies PublicSegment;
      }
    }
  }
  return null;
}
