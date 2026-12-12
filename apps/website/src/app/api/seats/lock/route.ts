import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { acquireSeatLocks, invalidateSeatCache, releaseSeatLocks } from "@/lib/redis";
import { seatHoldIpLimiter, seatHoldUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { publishBookingEvent } from "@/lib/bookingEvents";

export const dynamic = "force-dynamic";

const LOCK_DURATION_MINUTES = 5;

const lockSchema = z.object({
  tripId: z.string(),
  seatTemplateIds: z.array(z.string()).min(1).max(6).optional(),
  seatNo: z.string().min(1).optional(),
}).refine((value) => value.seatTemplateIds?.length || value.seatNo, {
  message: "seatTemplateIds or seatNo is required",
});

/**
 * POST /api/seats/lock
 *
 * Locks the requested seats for 5 minutes so the user can proceed to
 * payment without someone else grabbing them.
 *
 * Concurrency safety:
 * Prisma.$transaction with an explicit async tx callback ensures the
 * SELECT (to check availability) and UPDATE (to set status to LOCKED)
 * run as a single ACID unit. We read the reservations with a row-level
 * lock so that concurrent requests are serialised by Postgres.
 */
export async function POST(req: NextRequest) {
  const ipRate = await seatHoldIpLimiter.limit();
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  // Authenticate — only logged-in users can hold locks
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Log in to lock seats" }, { status: 401 });
  }
  const userRate = await seatHoldUserLimiter.limit(sessionUser.id);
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
      vehicle: { select: { seatTemplates: { select: { id: true, seatNumber: true } } } },
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  const seatTemplateIds = parsed.data.seatTemplateIds ?? trip.vehicle?.seatTemplates
    .filter((template) => template.seatNumber === parsed.data.seatNo)
    .map((template) => template.id) ?? [];
  if (!seatTemplateIds.length) {
    return NextResponse.json({ error: "Seat not found on this trip" }, { status: 404 });
  }

  // Use a Prisma transaction to atomically check + lock the seats.
  // This prevents race conditions when multiple users target the same seats.
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_DURATION_MINUTES * 60 * 1000);
  const lockOwner = sessionUser.id;
  const redisLocks = await acquireSeatLocks(tripId, seatTemplateIds, lockOwner, LOCK_DURATION_MINUTES * 60 * 1000);
  if (!redisLocks.acquired) {
    return NextResponse.json({ error: "One or more seats are currently being selected by another user" }, { status: 409 });
  }

  let result: { lockedUntil: string };
  try {
    result = await prisma.$transaction(async (tx) => {
    const templates = await tx.seatTemplate.findMany({
      where: {
        id: { in: seatTemplateIds },
        vehicle: { trips: { some: { id: tripId } } },
      },
      select: { id: true, seatNumber: true },
    });
    if (templates.length !== new Set(seatTemplateIds).size) {
      throw new Error("One or more selected seats are invalid");
    }
    const bookedSeats = await tx.seat.findMany({
      where: {
        tripId,
        seatNumber: { in: templates.map((template) => template.seatNumber) },
        OR: [
          { status: "BOOKED" },
          { status: "LOCKED", lockedUntil: { gt: now } },
        ],
      },
      select: { seatNumber: true },
    });
    if (bookedSeats.length > 0) {
      throw new Error("One or more seats are no longer available");
    }

    await tx.seatReservation.createMany({
      data: seatTemplateIds.map((seatTemplateId) => ({
        seatTemplateId,
        scheduleId: tripId,
        status: "AVAILABLE" as const,
      })),
      skipDuplicates: true,
    });

    // The conditional update is the concurrency guard: only one transaction
    // can change an AVAILABLE (or expired LOCKED) row to LOCKED.
    const locked = await tx.seatReservation.updateMany({
      where: {
        scheduleId: tripId,
        seatTemplateId: { in: seatTemplateIds },
        OR: [
          { status: "AVAILABLE" },
          { status: "LOCKED", lockedUntil: { lt: now } },
          { status: "PAYMENT_PENDING", lockedUntil: { lt: now } },
        ],
      },
      data: { status: "LOCKED", lockedAt: now, lockedUntil, lockedByUserId: sessionUser.id },
    });
    if (locked.count !== new Set(seatTemplateIds).size) {
      throw new Error("One or more seats are no longer available");
    }

      return { lockedUntil: lockedUntil.toISOString() };
    });
    await invalidateSeatCache(tripId);
    await publishBookingEvent(tripId, "seat_held", { tripId, seatTemplateIds, holdExpiresAt: result.lockedUntil });
  } catch (error) {
    await releaseSeatLocks(redisLocks.keys, lockOwner);
    if (error instanceof Error && (error.message.includes("no longer available") || error.message.includes("invalid"))) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Unable to lock seats", error);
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
