import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { invalidateSeatCache } from "@/lib/redis";
import { seatHoldIpLimiter, seatHoldUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

const LOCK_DURATION_MINUTES = 10;

const lockSchema = z.object({
  tripId: z.string(),
  seatTemplateIds: z.array(z.string()).min(1).max(6).optional(),
  seatNo: z.string().min(1).optional(),
  pickupId: z.string().optional(),
  dropId: z.string().optional(),
}).refine((value) => value.seatTemplateIds?.length || value.seatNo, {
  message: "seatTemplateIds or seatNo is required",
});

/**
 * POST /api/seats/lock
 *
 * Locks the requested seats for 10 minutes so the user can proceed to
 * payment without someone else grabbing them.
 *
 * Concurrency safety:
 * Prisma.$transaction with an explicit async tx callback ensures the
 * SELECT (to check availability) and UPDATE (to set status to LOCKED)
 * run as a single ACID unit. We read the reservations with a row-level
 * lock so that concurrent requests are serialised by Postgres.
 */
export async function POST(req: NextRequest) {
  // Authenticate — only logged-in users can hold locks
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Log in to lock seats" }, { status: 401 });
  }
  const [ipRate, userRate] = await Promise.all([
    seatHoldIpLimiter.limit(),
    seatHoldUserLimiter.limit(sessionUser.id),
  ]);
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, role: true },
  });
  if (!dbUser) {
    return NextResponse.json({ error: "User profile not found" }, { status: 404 });
  }

  // Validate the request body
  const body = await req.json().catch(() => null);
  const parsed = lockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { tripId } = parsed.data;

  // Ensure the trip exists
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      departureTime: true,
      journeyState: { select: { status: true } },
      bus: { include: { routePoints: true } },
      vehicle: { select: { seatTemplates: { select: { id: true, seatNumber: true } } } },
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (trip.departureTime <= new Date() || trip.journeyState?.status === "COMPLETED") return NextResponse.json({ error: "This trip has ended and is read-only" }, { status: 409 });
  const seatTemplateIds = parsed.data.seatTemplateIds ?? trip.vehicle?.seatTemplates
    .filter((template) => template.seatNumber === parsed.data.seatNo)
    .map((template) => template.id) ?? [];
  if (!seatTemplateIds.length) {
    return NextResponse.json({ error: "Seat not found on this trip" }, { status: 404 });
  }
  if (new Set(seatTemplateIds).size !== seatTemplateIds.length) return NextResponse.json({ error: "Seat selections must be unique" }, { status: 400 });

  // Use a Prisma transaction to atomically check + lock the seats.
  // This prevents race conditions when multiple users target the same seats.
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_DURATION_MINUTES * 60 * 1000);
  const lockOwner = sessionUser.id;
  let result: { lockedUntil: string };
  try {
    result = await prisma.$transaction(async (tx) => {
    const templates = (await tx.seatTemplate.findMany({
      where: {
        id: { in: seatTemplateIds },
        vehicle: { trips: { some: { id: tripId } } },
      },
      select: { id: true, seatNumber: true },
    })).sort((a, b) => a.seatNumber.localeCompare(b.seatNumber));
    if (templates.length !== new Set(seatTemplateIds).size) {
      throw new Error("One or more selected seats are invalid");
    }
    const points = trip.bus.routePoints;
    if (points.length && (!parsed.data.pickupId || !parsed.data.dropId)) throw new Error("Choose a pickup and drop point first");
    const pickup = points.find((point) => point.id === parsed.data.pickupId && point.type === "PICKUP");
    const drop = points.find((point) => point.id === parsed.data.dropId && point.type === "DROP");
    if (points.length && (!pickup || !drop)) throw new Error("Invalid pickup or drop point");
    const fromKm = pickup ? Number(pickup.distanceFromStartKm) : 0;
    const toKm = drop ? Number(drop.distanceFromStartKm) : 1_000_000_000;
    if (toKm <= fromKm) throw new Error("Drop point must be after pickup point");
    for (const template of templates) {
      // Serialize all competing interval writes for this trip and seat; the interval query below then decides conflicts.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tripId}), hashtext(${template.seatNumber}))`;
      if (!(await isSeatAvailable(tripId, template.seatNumber, fromKm, toKm, { db: tx, now }))) throw new Error("This seat is not available for this stretch, please choose another seat");
      await tx.seatReservation.create({ data: { scheduleId: tripId, seatTemplateId: template.id, status: "LOCKED", lockedAt: now, lockedUntil, lockedByUserId: sessionUser.id, fromKm, toKm } });
    }

      return { lockedUntil: lockedUntil.toISOString() };
    });
    await invalidateSeatCache(tripId);
    await publishBookingEvent(tripId, "seat_held", { tripId, seatTemplateIds, holdExpiresAt: result.lockedUntil });
  } catch (error) {
    if (error instanceof Error && (error.message.includes("not available") || error.message.includes("invalid") || error.message.includes("Choose a") || error.message.includes("Drop point"))) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    logRedactedError("Unable to lock seats", error);
    return NextResponse.json({ error: "Unable to lock seats" }, { status: 500 });
  }

  const response = NextResponse.json(
    {
      success: true,
      message: `Seats held for ${LOCK_DURATION_MINUTES} minutes`,
      lockedUntil: result.lockedUntil,
      expiresAt: result.lockedUntil,
    },
    { status: 200 }
  );
  Object.entries(ipRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
