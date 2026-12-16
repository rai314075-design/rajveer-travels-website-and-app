import type { NextRequest } from "next/server";
import { getAllowedWebsiteOrigins } from "@/lib/allowedOrigins";

export function hasAllowedMutationOrigin(request: NextRequest) {
  // Native clients authenticate with a bearer token and never send the web cookie.
  if (/^Bearer\s+\S+$/i.test(request.headers.get("authorization") ?? "")) return true;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const candidate = origin || referer;
  if (!candidate) return false;
  try {
    return getAllowedWebsiteOrigins().has(new URL(candidate).origin);
  } catch {
    return false;
  }
}
