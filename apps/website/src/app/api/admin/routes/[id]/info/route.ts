import { NextRequest, NextResponse } from "next/server";
import { RouteInformationUpdateSchema } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { ownedRouteWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";

export const dynamic = "force-dynamic";

function isAllowedMapsUrl(value: string | null) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "maps.google.com" ||
        url.hostname === "maps.app.goo.gl" ||
        url.hostname === "google.com" ||
        url.hostname === "www.google.com");
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid route ID" }, { status: 400 });
  const route = await prisma.route.findFirst({
    where: { id: params.id, ...ownedRouteWhere(guard.user) },
    select: {
      id: true,
      pickupPoint: true,
      dropPoint: true,
      pickupAddress: true,
      pickupMapsUrl: true,
      dropAddress: true,
      dropMapsUrl: true,
    },
  });
  if (!route) return NextResponse.json({ error: "Route not found" }, { status: 404 });
  return NextResponse.json(route, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid route ID" }, { status: 400 });
  const rateResult = await adminLimiter.limit(guard.user.id);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const parsed = RouteInformationUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const pickupMapsUrl = parsed.data.pickupMapsUrl?.trim() || null;
  const dropMapsUrl = parsed.data.dropMapsUrl?.trim() || null;
  if (!isAllowedMapsUrl(pickupMapsUrl) || !isAllowedMapsUrl(dropMapsUrl)) {
    return NextResponse.json({ error: "Map links must use a supported Google Maps HTTPS URL." }, { status: 400 });
  }

  const ownedRoute = await prisma.route.findFirst({ where: { id: params.id, ...ownedRouteWhere(guard.user) }, select: { id: true } });
  if (!ownedRoute) return NextResponse.json({ error: "Route not found" }, { status: 404 });
  const route = await prisma.route.update({
    where: { id: ownedRoute.id },
    data: {
      pickupAddress: parsed.data.pickupAddress?.trim() || null,
      pickupMapsUrl,
      dropAddress: parsed.data.dropAddress?.trim() || null,
      dropMapsUrl,
    },
    select: {
      id: true,
      pickupPoint: true,
      dropPoint: true,
      pickupAddress: true,
      pickupMapsUrl: true,
      dropAddress: true,
      dropMapsUrl: true,
    },
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") return null;
    throw error;
  });
  if (!route) return NextResponse.json({ error: "Route not found" }, { status: 404 });
  const response = NextResponse.json(route, { headers: { "Cache-Control": "private, no-store" } });
  Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
