import { NextRequest, NextResponse } from "next/server";
import { placeSuggestLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getPublicRouteData, routePlaces } from "@/lib/publicRoutes";
import { normalizeAndMatchPlace } from "@/lib/placeMatching";

export const revalidate = 120;

export async function GET(request: NextRequest) {
  const limited = await placeSuggestLimiter.limit();
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const q = new URL(request.url).searchParams.get("q")?.slice(0, 120) ?? "";
  const routes = await getPublicRouteData();
  const results = q.trim() ? normalizeAndMatchPlace(q, routePlaces(routes)).slice(0, 8).map(({ rank: _rank, ...place }) => place) : [];
  const response = NextResponse.json({ results }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=60" } });
  Object.entries(limited.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
