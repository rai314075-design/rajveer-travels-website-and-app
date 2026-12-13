import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calculateFare } from "@/lib/calculateFare";
import { tripInfoLimiter, RateLimiter } from "@/lib/rate-limiter";

const querySchema = z.object({ pickupId: z.string().min(1), dropId: z.string().min(1), seatCount: z.coerce.number().int().positive().max(6).default(1) });
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const limited = await tripInfoLimiter.limit();
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, include: { bus: { include: { routePoints: true, specialFares: true } } } });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  try {
    const fare = calculateFare(trip, parsed.data.pickupId, parsed.data.dropId, parsed.data.seatCount);
    return NextResponse.json(fare, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid fare request" }, { status: 400 });
  }
}
