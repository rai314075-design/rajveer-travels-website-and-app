import { NextRequest, NextResponse } from "next/server";
import { placeSuggestLimiter, RateLimiter } from "@/lib/rate-limiter";
import type { GroupedPlaceSuggestions } from "@/lib/placeSearchV2";
import { getPlaceSuggestionRoutes, suggestPlacesV2 } from "@/lib/placeSearchV2";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = await placeSuggestLimiter.limit();
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);

  const query = new URL(request.url).searchParams.get("q")?.slice(0, 120) ?? "";
  const groups: GroupedPlaceSuggestions = query.trim().length >= 2
    ? suggestPlacesV2(query, await getPlaceSuggestionRoutes())
    : { groups: [
        { label: "Cities", type: "city", items: [] },
        { label: "Pickup/drop points", type: "point", items: [] },
      ] };
  const response = NextResponse.json(groups, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=60" } });
  Object.entries(limited.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
