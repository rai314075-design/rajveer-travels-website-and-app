import { calculateLowestSeatFare } from "@/lib/calculateFare";
import { readRouteStops } from "@/lib/routeStops";
import { placeMatchRank } from "@/lib/placeMatching";

type RoutePoint = { id: string; city: string; name: string; address?: string | null; time: string | null; order: number; type: string; distanceFromStartKm: number | { toString(): string }; fare: number | { toString(): string } | null };
type SearchTrip = { route: { source: string; destination: string; distanceKm: number; stops: Parameters<typeof readRouteStops>[0]; pickupPoint: string | null; dropPoint: string | null }; bus: { routePoints: RoutePoint[] }; baseFare: number | { toString(): string } | null };

export function normalizeCity(value: string) { return value.trim().replace(/\s+/g, " ").toLocaleLowerCase(); }

export function findStopsJourney<T extends SearchTrip>(trip: T, source: string, destination: string) {
  const stops = readRouteStops(trip.route.stops, trip.route.source, trip.route.destination, trip.route.distanceKm, trip.route.pickupPoint, trip.route.dropPoint);
  const matchingIndex = (query: string, type: "PICKUP" | "DROP") => stops.map((stop, index) => {
    const pointNames = trip.bus.routePoints.filter((point) => point.order === stop.order && point.type === type).map((point) => point.name);
    const ranks = [stop.name, stop.point, ...pointNames].map((name) => placeMatchRank(query, name)).filter((rank): rank is number => rank !== null);
    return { index, rank: ranks.length ? Math.min(...ranks) : Infinity };
  }).filter((item) => Number.isFinite(item.rank)).sort((a, b) => a.rank - b.rank || a.index - b.index)[0]?.index ?? -1;
  const fromIndex = matchingIndex(source, "PICKUP");
  const toIndex = matchingIndex(destination, "DROP");
  if (fromIndex < 0 || toIndex <= fromIndex) return null;
  const fromStop = stops[fromIndex]; const toStop = stops[toIndex];
  const points = stops.map((stop, index) => {
    const existing = trip.bus.routePoints.find((candidate) => candidate.order === stop.order && normalizeCity(candidate.city) === normalizeCity(stop.name));
    const bestPoint = (type: "PICKUP" | "DROP", query: string) => trip.bus.routePoints.filter((candidate) => candidate.type === type && candidate.order === stop.order && normalizeCity(candidate.city) === normalizeCity(stop.name))
      .map((candidate) => ({ candidate, rank: placeMatchRank(query, candidate.name) ?? placeMatchRank(query, candidate.city) ?? 10 }))
      .sort((a, b) => a.rank - b.rank)[0]?.candidate;
    const pickup = index < stops.length - 1 ? bestPoint("PICKUP", source) : undefined;
    const drop = index > 0 ? bestPoint("DROP", destination) : undefined;
    const common = { id: `route-stop-${stop.order}`, city: stop.name, name: stop.point, address: null, time: existing?.time ?? null, order: stop.order, distanceFromStartKm: stop.distanceFromSource, fare: stop.fare };
    return { stop, point: existing, pickup: pickup ?? (index < stops.length - 1 ? { ...common, type: "PICKUP" } : undefined), drop: drop ?? (index > 0 ? { ...common, type: "DROP" } : undefined) };
  });
  const fromPoint = points[fromIndex].pickup;
  const toPoint = points[toIndex].drop;
  if (!fromPoint || !toPoint) return null;
  const fareTrip = { ...trip, bus: { routePoints: points.flatMap(({ pickup, drop }) => [pickup, drop].filter((point): point is NonNullable<typeof point> => Boolean(point))) } };
  return {
    fromIndex, toIndex, fromStop, toStop, fromPoint, toPoint,
    fare: calculateLowestSeatFare(fareTrip as unknown as Parameters<typeof calculateLowestSeatFare>[0], fromPoint.id, toPoint.id),
    stops: points.map(({ stop, point }) => ({ city: stop.name, time: point?.time ?? null })),
  };
}

export function segmentDuration(from: string, to: string) {
  const minute = (value: string) => {
    const match = value.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([ap]m))?$/i);
    if (!match) return null;
    let hour = Number(match[1]); const min = Number(match[2]);
    if (min > 59 || hour > (match[3] ? 12 : 23) || hour < (match[3] ? 1 : 0)) return null;
    if (match[3]) hour = hour % 12 + (match[3].toLocaleLowerCase() === "pm" ? 12 : 0);
    return hour * 60 + min;
  };
  const start = minute(from); const end = minute(to);
  if (start === null || end === null) return null;
  const duration = (end - start + 1440) % 1440;
  return `${Math.floor(duration / 60)}h ${duration % 60}m`;
}
