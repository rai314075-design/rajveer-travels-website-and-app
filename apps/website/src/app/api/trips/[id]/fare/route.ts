import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calculateFare } from "@/lib/calculateFare";
import { tripInfoLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isValidRecordId } from "@/lib/recordId";
import { getCustomSession } from "@/lib/session";

const querySchema = z.object({ pickupId: z.string().min(1), dropId: z.string().min(1), seatCount: z.coerce.number().int().positive().max(6).default(1), seatTemplateIds: z.string().optional() });
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view trip fares." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const limited = await tripInfoLimiter.limit();
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, include: { bus: { include: { routePoints: true, specialFares: true } }, route: { select: { stops: true } }, vehicle: { include: { seatTemplates: { select: { id: true, type: true } } } } } });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  try {
    const selectedIds = parsed.data.seatTemplateIds?.split(",").filter(Boolean) ?? [];
    const selectedTemplates = selectedIds.map((id) => trip.vehicle?.seatTemplates.find((seat) => seat.id === id));
    if (selectedIds.length && (selectedIds.length !== parsed.data.seatCount || selectedTemplates.some((seat) => !seat))) return NextResponse.json({ error: "One or more selected seats are invalid." }, { status: 400 });
    const seatTypes = selectedTemplates.flatMap((seat) => seat ? [seat.type] : []);
    const fare = calculateFare(trip, parsed.data.pickupId, parsed.data.dropId, parsed.data.seatCount, seatTypes);
    return NextResponse.json({
      ...fare,
      pickup: { ...fare.pickup, distanceFromStartKm: Number(fare.pickup.distanceFromStartKm), fare: Number(fare.pickup.fare) },
      drop: { ...fare.drop, distanceFromStartKm: Number(fare.drop.distanceFromStartKm), fare: Number(fare.drop.fare) },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid fare request" }, { status: 400 });
  }
}
