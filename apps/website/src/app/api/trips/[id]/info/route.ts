import { NextResponse } from "next/server";
import { TripPublicInfoSchema } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { RateLimiter, tripInfoLimiter } from "@/lib/rate-limiter";
import { isValidRecordId } from "@/lib/recordId";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view trip details." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const rateResult = await tripInfoLimiter.limit();
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const trip = await prisma.trip.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      bus: {
        select: {
          operator: true,
          busNumber: true,
          type: true,
          description: true,
          amenities: true,
          hasWifi: true,
          hasChargingPoints: true,
          images: true,
          imageMetadata: true,
        },
      },
      route: {
        select: {
          source: true,
          destination: true,
          pickupPoint: true,
          dropPoint: true,
          pickupAddress: true,
          pickupMapsUrl: true,
          dropAddress: true,
          dropMapsUrl: true,
        },
      },
    },
  });

  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  const { imageMetadata, images, ...busFields } = trip.bus;
  const response = TripPublicInfoSchema.parse({
    ...trip,
    bus: { ...busFields, imageGallery: normalizeBusImageGallery(images, imageMetadata) },
  });
  const result = NextResponse.json(response, {
    headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" },
  });
  Object.entries(rateResult.headers).forEach(([key, value]) => result.headers.set(key, value));
  return result;
}
