import { NextRequest, NextResponse } from "next/server";
import { routeResolveLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getPublicRouteData } from "@/lib/publicRoutes";
import { placeMatchRank, placeSlug } from "@/lib/placeMatching";

export const revalidate = 120;

export async function GET(request: NextRequest) {
  const limited = await routeResolveLimiter.limit();
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const params = new URL(request.url).searchParams;
  const from = params.get("from")?.slice(0, 120) ?? "";
  const to = params.get("to")?.slice(0, 120) ?? "";
  const routes = await getPublicRouteData();
  const allMatches = routes.flatMap((route) => {
    const stops = route.orderedStops;
    const find = (query: string, side: "from" | "to") => {
      const rankedStops = stops.map((stop, index) => {
        const stopRanks = [stop.name, stop.point].map((name) => placeMatchRank(query, name)).filter((rank): rank is number => rank !== null);
        const relevant = route.trips.flatMap((trip) => trip.bus.routePoints.filter((point) => point.order === stop.order && point.type === (side === "from" ? "PICKUP" : "DROP")));
        const ranks = [...stopRanks, ...relevant.map((point) => placeMatchRank(query, point.name)).filter((rank): rank is number => rank !== null)];
        return { stop, index, rank: ranks.length ? Math.min(...ranks) : Infinity };
      }).filter((item) => Number.isFinite(item.rank)).sort((a, b) => a.rank - b.rank || a.index - b.index);
      const match = rankedStops[0];
      if (!match) return null;
      const { stop, index } = match;
      const pointOptions = route.trips.flatMap((trip) => trip.bus.routePoints.filter((point) => point.order === stop.order && point.type === (side === "from" ? "PICKUP" : "DROP")));
      const ranked = pointOptions.map((point) => ({ point, rank: placeMatchRank(query, point.name) })).filter((item): item is { point: (typeof pointOptions)[number]; rank: number } => item.rank !== null).sort((a, b) => a.rank - b.rank);
      return { index, stop, point: ranked[0]?.point ?? pointOptions[0] ?? null };
    };
    const start = find(from, "from"); const end = find(to, "to");
    if (!start || !end || end.index <= start.index) return [];
    return [{ slug: `${placeSlug(start.stop.name)}-to-${placeSlug(end.stop.name)}`, origin: route.source, destination: route.destination,
      matchedPickupPoint: start.point ? { name: start.point.name, city: start.stop.name } : { name: start.stop.point, city: start.stop.name },
      matchedDropPoint: end.point ? { name: end.point.name, city: end.stop.name } : { name: end.stop.point, city: end.stop.name },
      orderedStops: route.orderedStops.map((stop) => ({ name: stop.name, point: stop.point, order: stop.order })), upcomingActiveTrips: route.trips.length }];
  });
  const matchesBySlug = new Map<string, (typeof allMatches)[number]>();
  for (const match of allMatches) if (!matchesBySlug.has(match.slug) || match.upcomingActiveTrips > matchesBySlug.get(match.slug)!.upcomingActiveTrips) matchesBySlug.set(match.slug, match);
  const matches = [...matchesBySlug.values()];
  const response = NextResponse.json({ routes: matches }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=60" } });
  Object.entries(limited.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
