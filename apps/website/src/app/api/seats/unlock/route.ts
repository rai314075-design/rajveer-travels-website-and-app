import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { invalidateSeatCache } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { seatUnlockUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";

const schema = z.object({
  tripId: z.string().min(1),
  seatTemplateIds: z.array(z.string().min(1)).min(1).max(6),
  pickupId: z.string().min(1).optional(),
  dropId: z.string().min(1).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to unlock seats" }, { status: 401 });
  const rateLimit = await seatUnlockUserLimiter.limit(user.id);
  if (!rateLimit.success) return RateLimiter.createRateLimitResponse(rateLimit);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const trip = await prisma.trip.findUnique({ where: { id: parsed.data.tripId }, include: { bus: { include: { routePoints: true } } } });
    if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
    const points = trip.bus.routePoints;
    const pickup = points.find((p) => p.id === parsed.data.pickupId && p.type === "PICKUP");
    const drop = points.find((p) => p.id === parsed.data.dropId && p.type === "DROP");
    if (points.length && (!pickup || !drop)) return NextResponse.json({ error: "Invalid pickup/drop selection" }, { status: 400 });
    const fromKm = pickup ? Number(pickup.distanceFromStartKm) : 0;
    const toKm = drop ? Number(drop.distanceFromStartKm) : 1_000_000_000;
    if (toKm <= fromKm) return NextResponse.json({ error: "Drop point must be after pickup point" }, { status: 400 });

    const seatTemplateIds = [...new Set(parsed.data.seatTemplateIds)];
    // Release only this user's exact interval holds.
    const released = await prisma.seatReservation.deleteMany({
      where: { scheduleId: trip.id, seatTemplateId: { in: seatTemplateIds }, status: "LOCKED", lockedByUserId: user.id, fromKm, toKm },
    });
    if (released.count > 0) {
      await invalidateSeatCache(trip.id);
      await publishBookingEvent(trip.id, "seat_released", { tripId: trip.id, seatTemplateIds });
    }
    return NextResponse.json({ success: true, released: released.count });
  } catch (error) {
    logRedactedError("Unable to unlock seats", error);
    return NextResponse.json({ error: "Unable to unlock seats" }, { status: 500 });
  }
}
