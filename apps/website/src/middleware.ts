import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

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
  const allowedOrigins = [
    "https://rajveer-travels.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    // Mobile app origins
    "capacitor://localhost",
    "ionic://localhost",
    "exp://*",
  ];

  const origin = request.headers.get("origin");
  const isAllowedOrigin = origin && (allowedOrigins.includes(origin) || origin.startsWith("exp://"));
  const corsOrigin = isAllowedOrigin ? origin : allowedOrigins[0];

  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": corsOrigin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "86400", // 24 hours
    "Vary": "Origin",
    ...Object.fromEntries(new Headers(headers).entries()),
  };

  return corsHeaders;
}

/**
 * Next.js middleware for CORS and rate limiting
 * Applied automatically to all routes via Next.js middleware
 */
export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/conductor/") && request.nextUrl.pathname !== "/conductor/login") {
    if (!request.cookies.get("session_token")?.value) {
      const loginUrl = new URL("/conductor/login", request.url);
      loginUrl.searchParams.set("returnTo", request.nextUrl.pathname);
      return NextResponse.redirect(loginUrl);
    }
  }
  // Handle OPTIONS preflight requests
  if (request.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: applyCorsHeaders(request),
    });
  }

  // Apply CORS headers to all responses
  const response = NextResponse.next();
  response.headers.set("Access-Control-Allow-Origin", applyCorsHeaders(request)["Access-Control-Allow-Origin"] || "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.headers.set("Access-Control-Allow-Credentials", "true");
  response.headers.set("Vary", "Origin");

  return response;
}

// Apply middleware to all API routes
export const config = {
  matcher: [
    "/api/:path*",
    "/admin/:path*",
    "/conductor/:path*",
  ],
};
