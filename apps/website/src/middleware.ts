import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAllowedWebsiteOrigins } from "@/lib/allowedOrigins";
import { isKnownPlaceAlias, placeSlug } from "@/lib/placeMatching";
const LEGACY_SESSION_COOKIE = "session_token";

// Lightweight middleware guard; endpoint-specific limits use shared Redis.
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

const MAX_REQUESTS = 100; // requests per window per IP
const WINDOW_MS = 60_000; // 1 minute

export function rateLimitMiddleware(request: NextRequest) {
  const ip = request.ip ?? "unknown";
  const now = Date.now();

  const entry = rateLimitStore.get(ip);

  if (entry && now < entry.resetAt) {
    entry.count += 1;
    if (entry.count > MAX_REQUESTS) {
      return new NextResponse(
        JSON.stringify({ error: "Too many requests. Please try again later." }),
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil((entry.resetAt - now) / 1000)),
            "Content-Type": "application/json",
            "X-RateLimit-Limit": String(MAX_REQUESTS),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(Math.ceil(entry.resetAt / 1000)),
          },
        }
      );
    }
  } else {
    rateLimitStore.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  }

  return undefined; // Continue processing
}

/**
 * CORS configuration for mobile app compatibility
 * Allows requests from the React Native mobile app in production
 */
export function applyCorsHeaders(request: NextRequest, headers: HeadersInit = {}) {
  const allowedOrigins = new Set([...getAllowedWebsiteOrigins(), "capacitor://localhost", "ionic://localhost"]);
  const origin = request.headers.get("origin");
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400", // 24 hours
    "Vary": "Origin",
    ...Object.fromEntries(new Headers(headers).entries()),
  };
  if (origin && allowedOrigins.has(origin)) {
    corsHeaders["Access-Control-Allow-Origin"] = origin;
    corsHeaders["Access-Control-Allow-Credentials"] = "true";
  }

  return corsHeaders;
}

/**
 * Next.js middleware for CORS and rate limiting
 * Applied automatically to all routes via Next.js middleware
 */
export async function middleware(request: NextRequest) {
  const publicBusSlug = request.nextUrl.pathname.match(/^\/bus\/([^/]+)$/i)?.[1];
  if (publicBusSlug) {
    let decodedSlug = publicBusSlug;
    try { decodedSlug = decodeURIComponent(publicBusSlug); } catch { /* the page will return 404 for malformed paths */ }
    const parts = decodedSlug.split(/-to-/i);
    const normalizedSlug = parts.length === 2 ? `${placeSlug(parts[0])}-to-${placeSlug(parts[1])}` : decodedSlug.toLocaleLowerCase();
    const hasKnownAlias = parts.length === 2 && parts.some(isKnownPlaceAlias);
    if (hasKnownAlias) {
      try {
        const resolveUrl = new URL("/api/routes/resolve", request.url);
        resolveUrl.searchParams.set("from", parts[0].replace(/-/g, " "));
        resolveUrl.searchParams.set("to", parts[1].replace(/-/g, " "));
        const forwardedFor = request.headers.get("x-forwarded-for");
        const resolved = await fetch(resolveUrl, { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : undefined, cache: "no-store" });
        if (resolved.ok) {
          const payload = await resolved.json() as { routes?: Array<{ slug?: string }> };
          const canonical = payload.routes?.[0]?.slug;
          if (canonical && canonical !== normalizedSlug) return NextResponse.redirect(new URL(`/bus/${canonical}`, request.url), 301);
        }
      } catch { /* leave matching and not-found handling to the route page */ }
    }
    if (normalizedSlug !== decodedSlug) return NextResponse.redirect(new URL(`/bus/${normalizedSlug}`, request.url), 301);
  }

  const originHeaders = applyCorsHeaders(request);
  const hasBearer = request.headers.get("authorization")?.toLowerCase().startsWith("bearer ") ?? false;
  const changesState = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase());
  const hasWebsiteSession = request.cookies.has("rt_session") || request.cookies.has("__Host-rt_session");
  if (changesState && hasWebsiteSession && !hasBearer) {
    const suppliedOrigin = request.headers.get("origin");
    const referer = request.headers.get("referer");
    let sourceOrigin = suppliedOrigin;
    if (!sourceOrigin && referer) {
      try { sourceOrigin = new URL(referer).origin; } catch { sourceOrigin = null; }
    }
    if (!sourceOrigin || !getAllowedWebsiteOrigins().has(sourceOrigin)) {
      const response = NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
      if (request.cookies.has(LEGACY_SESSION_COOKIE)) response.cookies.set(LEGACY_SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });
      return response;
    }
  }

  // Handle OPTIONS preflight requests
  if (request.method === "OPTIONS") {
    const response = new NextResponse(null, { status: 204, headers: originHeaders });
    if (request.cookies.has(LEGACY_SESSION_COOKIE)) response.cookies.set(LEGACY_SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });
    return response;
  }

  // Apply CORS headers to all responses
  const response = NextResponse.next();
  Object.entries(originHeaders).forEach(([name, value]) => response.headers.set(name, value));
  if (request.cookies.has(LEGACY_SESSION_COOKIE)) response.cookies.set(LEGACY_SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });

  return response;
}

// Apply middleware to all API routes
export const config = {
  matcher: [
    "/bus/:path*",
    "/api/:path*",
    "/admin/:path*",
    "/conductor/:path*",
  ],
};
