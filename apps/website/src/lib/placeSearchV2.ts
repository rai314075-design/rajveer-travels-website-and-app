import { calculateLowestSeatFare } from "@/lib/calculateFare";
import { readRouteStops } from "@/lib/routeStops";
import { normalizePlace, placeMatchRank } from "@/lib/placeMatching";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";

export type PlaceKind = "city" | "point";
export type JourneySide = "from" | "to";

type StoredPoint = {
  id: string;
  type: string;
  name: string;
  city: string;
  order: number;
  time: string | null;
  distanceFromStartKm: number | { toString(): string };
  fare: number | { toString(): string } | null;
};

type SearchTrip = {
  id: string;
  routeId: string;
  route: {
    id?: string;
    source: string;
    destination: string;
    distanceKm: number;
    stops: Parameters<typeof readRouteStops>[0];
    pickupPoint: string | null;
    dropPoint: string | null;
  };
  bus: { routeId?: string | null; routePoints: StoredPoint[] };
  baseFare?: number | { toString(): string } | null;
};

export type PlaceSuggestionV2 = { type: PlaceKind; name: string; city: string; upcomingTrips: number };
export type GroupedPlaceSuggestions = {
  groups: Array<{ label: "Cities" | "Pickup/drop points"; type: PlaceKind; items: PlaceSuggestionV2[] }>;
};

function orderedStops(trip: SearchTrip) {
  return readRouteStops(trip.route.stops, trip.route.source, trip.route.destination, trip.route.distanceKm, trip.route.pickupPoint, trip.route.dropPoint);
}

/** Only use bus-level points when their order, city, and distance verify against this trip's route. */
export function busPointsMatchTripRoute(trip: SearchTrip, stops = orderedStops(trip)) {
  if (trip.bus.routeId && trip.route.id && trip.bus.routeId !== trip.route.id) return false;
  const routePoints = trip.bus.routePoints;
  return routePoints.length > 0 && routePoints.every((point) => {
    const stop = stops.find((item) => item.order === point.order);
    return Boolean(stop)
      && normalizePlace(stop!.name) === normalizePlace(point.city)
      && Math.abs(Number(stop!.distanceFromSource) - Number(point.distanceFromStartKm)) < 0.01;
  });
}

function routePointFor(trip: SearchTrip, stop: ReturnType<typeof orderedStops>[number], kind: "PICKUP" | "DROP", query: string, includeBusPoints: boolean): StoredPoint {
  const candidates = includeBusPoints
    ? trip.bus.routePoints.filter((point) => point.type === kind && point.order === stop.order && normalizePlace(point.city) === normalizePlace(stop.name))
    : [];
  const actual = candidates
    .map((point) => ({ point, rank: placeMatchRank(query, point.name) ?? 10 }))
    .sort((a, b) => a.rank - b.rank)[0]?.point;
  return actual ?? {
    id: `route-stop-${stop.order}-${kind.toLocaleLowerCase()}`,
    type: kind,
    name: stop.point,
    city: stop.name,
    order: stop.order,
    time: null,
    distanceFromStartKm: stop.distanceFromSource,
    fare: stop.fare,
  };
}

export function matchJourneySide<T extends SearchTrip>(trip: T, query: string, type: PlaceKind | undefined, side: JourneySide) {
  const stops = orderedStops(trip);
  const validBusPoints = busPointsMatchTripRoute(trip, stops);
  const candidates = stops.flatMap((stop, index) => {
    if ((side === "from" && index >= stops.length - 1) || (side === "to" && index === 0)) return [];
    const routePointType = side === "from" ? "PICKUP" : "DROP";
    const busPoints = validBusPoints ? trip.bus.routePoints.filter((point) => point.type === routePointType && point.order === stop.order) : [];
    if (type === "point" && !validBusPoints) return [];
    const names = type === "city"
      ? [stop.name]
      : type === "point"
        ? [stop.point, ...busPoints.map((point) => point.name)]
        : [stop.name, stop.point, ...busPoints.map((point) => point.name)];
    const ranks = names.map((name) => placeMatchRank(query, name)).filter((rank): rank is number => rank !== null);
    return ranks.length ? [{ index, rank: Math.min(...ranks) }] : [];
  });
  return candidates.sort((a, b) => a.rank - b.rank || a.index - b.index)[0] ?? null;
}

export function findPlaceJourney<T extends SearchTrip>(trip: T, source: string, destination: string, fromType?: PlaceKind, toType?: PlaceKind) {
  const stops = orderedStops(trip);
  const fromMatch = matchJourneySide(trip, source, fromType, "from");
  const toMatch = matchJourneySide(trip, destination, toType, "to");
  if (!fromMatch || !toMatch || toMatch.index <= fromMatch.index) return null;

  const validBusPoints = busPointsMatchTripRoute(trip, stops);
  const fromPoint = routePointFor(trip, stops[fromMatch.index], "PICKUP", source, validBusPoints);
  const toPoint = routePointFor(trip, stops[toMatch.index], "DROP", destination, validBusPoints);
  const fareTrip = {
    ...trip,
    bus: {
      routePoints: stops.flatMap((stop, index) => [
        ...(index < stops.length - 1 ? [routePointFor(trip, stop, "PICKUP", source, validBusPoints)] : []),
        ...(index > 0 ? [routePointFor(trip, stop, "DROP", destination, validBusPoints)] : []),
      ]),
    },
  };

  try {
    const fare = calculateLowestSeatFare(fareTrip as unknown as Parameters<typeof calculateLowestSeatFare>[0], fromPoint.id, toPoint.id);
    return {
      fromIndex: fromMatch.index,
      toIndex: toMatch.index,
      fromStop: stops[fromMatch.index],
      toStop: stops[toMatch.index],
      fromPoint,
      toPoint,
      fare,
      stops: stops.map((stop) => ({ city: stop.name, time: validBusPoints ? trip.bus.routePoints.find((point) => point.order === stop.order && normalizePlace(point.city) === normalizePlace(stop.name))?.time ?? null : null })),
      fromIsPoint: fromType === "point",
      toIsPoint: toType === "point",
    };
  } catch {
    return null;
  }
}

type SuggestionRoute = {
  id: string;
  orderedStops: Array<{ name: string; point: string; distanceFromSource: number; order: number }>;
  trips: Array<{ id: string; routeId: string; bus: { routeId: string | null; routePoints: StoredPoint[] } }>;
};

const getCachedPlaceSuggestionRoutes = unstable_cache(async () => {
  const now = new Date();
  const upcomingTripFilter = {
    isActive: true,
    deletedAt: null,
    departureTime: { gt: now },
    bus: { isActive: true, deletedAt: null },
  };
  const routes = await prisma.route.findMany({
    where: { isActive: true, trips: { some: upcomingTripFilter } },
    select: {
      id: true,
      source: true,
      destination: true,
      distanceKm: true,
      stops: true,
      pickupPoint: true,
      dropPoint: true,
      trips: {
        where: upcomingTripFilter,
        select: {
          id: true,
          routeId: true,
          bus: { select: { routeId: true, routePoints: { select: { id: true, type: true, name: true, city: true, order: true, time: true, distanceFromStartKm: true, fare: true } } } },
        },
      },
    },
  });
  return routes.map((route) => ({
    id: route.id,
    orderedStops: readRouteStops(route.stops, route.source, route.destination, route.distanceKm, route.pickupPoint, route.dropPoint),
    trips: route.trips.map((trip) => ({
      id: trip.id,
      routeId: trip.routeId,
      bus: {
        routeId: trip.bus.routeId,
        routePoints: trip.bus.routePoints.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), fare: Number(point.fare) })),
      },
    })),
  }));
}, ["place-suggestions-v2"], { revalidate: 300 });

export function getPlaceSuggestionRoutes() {
  return getCachedPlaceSuggestionRoutes();
}

function addTripIds(target: Map<string, { type: PlaceKind; name: string; city: string; rank: number; tripIds: Set<string> }>, type: PlaceKind, name: string, city: string, query: string, tripIds: string[]) {
  if (!name.trim()) return;
  const rank = Math.min(placeMatchRank(query, name) ?? Infinity, type === "point" ? (placeMatchRank(query, city) ?? Infinity) + 1 : Infinity);
  if (!Number.isFinite(rank)) return;
  const key = `${type}:${normalizePlace(name)}:${normalizePlace(city)}`;
  const current = target.get(key) ?? { type, name, city, rank, tripIds: new Set<string>() };
  current.rank = Math.min(current.rank, rank);
  tripIds.forEach((id) => current.tripIds.add(id));
  target.set(key, current);
}

export function suggestPlacesV2(query: string, routes: SuggestionRoute[]): GroupedPlaceSuggestions {
  const suggestions = new Map<string, { type: PlaceKind; name: string; city: string; rank: number; tripIds: Set<string> }>();
  for (const route of routes) {
    for (const stop of route.orderedStops) {
      const routeTripIds = route.trips.map((trip) => trip.id);
      addTripIds(suggestions, "city", stop.name, stop.name, query, routeTripIds);
      if (normalizePlace(stop.point) !== normalizePlace(stop.name)) addTripIds(suggestions, "point", stop.point, stop.name, query, routeTripIds);
    }
    for (const trip of route.trips) {
      const valid = trip.routeId === route.id && (!trip.bus.routeId || trip.bus.routeId === route.id) && trip.bus.routePoints.length > 0 && trip.bus.routePoints.every((point) => {
        const stop = route.orderedStops.find((item) => item.order === point.order);
        return Boolean(stop) && normalizePlace(stop!.name) === normalizePlace(point.city)
          && Math.abs(Number(stop!.distanceFromSource) - Number(point.distanceFromStartKm)) < 0.01;
      });
      if (!valid) continue;
      for (const point of trip.bus.routePoints) addTripIds(suggestions, "point", point.name, point.city, query, [trip.id]);
    }
  }

  const ranked = [...suggestions.values()].sort((a, b) => a.rank - b.rank || a.type.localeCompare(b.type) || a.name.localeCompare(b.name)).slice(0, 8);
  const toItems = (type: PlaceKind) => ranked.filter((item) => item.type === type).map(({ rank: _rank, tripIds, ...item }) => ({ ...item, upcomingTrips: tripIds.size }));
  return { groups: [
    { label: "Cities", type: "city", items: toItems("city") },
    { label: "Pickup/drop points", type: "point", items: toItems("point") },
  ] };
}

export function closePlaceSuggestions<T extends SearchTrip>(trips: T[], query: string, type: PlaceKind | undefined, side: JourneySide) {
  const suggestions = new Map<string, PlaceSuggestionV2 & { rank: number; tripIds: Set<string> }>();
  for (const trip of trips) {
    const stops = orderedStops(trip);
    const validBusPoints = busPointsMatchTripRoute(trip, stops);
    for (const [index, stop] of stops.entries()) {
      if ((side === "from" && index >= stops.length - 1) || (side === "to" && index === 0)) continue;
      const kind = side === "from" ? "PICKUP" : "DROP";
      const values: Array<{ type: PlaceKind; name: string; city: string }> = type === "point"
        ? (validBusPoints ? [...new Set([...(normalizePlace(stop.point) !== normalizePlace(stop.name) ? [stop.point] : []), ...trip.bus.routePoints.filter((point) => point.type === kind && point.order === stop.order).map((point) => point.name)])].map((name) => ({ type: "point", name, city: stop.name })) : [])
        : type === "city"
          ? [{ type: "city", name: stop.name, city: stop.name }]
          : [{ type: "city", name: stop.name, city: stop.name }, ...(normalizePlace(stop.point) !== normalizePlace(stop.name) ? [{ type: "point" as const, name: stop.point, city: stop.name }] : [])];
      for (const value of values) {
        const rank = placeMatchRank(query, value.name);
        if (rank !== 3) continue;
        const key = `${value.type}:${normalizePlace(value.name)}:${normalizePlace(value.city)}`;
        const current = suggestions.get(key);
        if (current) { current.tripIds.add(trip.id); continue; }
        suggestions.set(key, { ...value, upcomingTrips: 0, rank, tripIds: new Set([trip.id]) });
      }
    }
  }
  return [...suggestions.values()].sort((a, b) => a.rank - b.rank || b.tripIds.size - a.tripIds.size || a.name.localeCompare(b.name)).slice(0, 3).map(({ rank: _rank, tripIds, ...suggestion }) => ({ ...suggestion, upcomingTrips: tripIds.size }));
}
