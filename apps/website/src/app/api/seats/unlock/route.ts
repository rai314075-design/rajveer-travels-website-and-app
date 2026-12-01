import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { getSeatLocks, invalidateSeatCache, releaseSeatLock, seatLockKey } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";
export const dynamic = "force-dynamic";


const unlockSchema = z.object({
  tripId: z.string(),
  seatTemplateIds: z.array(z.string()).min(1),
});

/**
 * POST /api/seats/unlock
 *
 * Releases a seat lock so other users can book it. Only the user who
 * locked the seat (or an admin) can unlock it.
 */
export async function POST(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Log in to unlock seats" }, { status: 401 });
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, role: true },
  });
  if (!dbUser) {
    return NextResponse.json({ error: "User profile not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const parsed = unlockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { tripId, seatTemplateIds } = parsed.data;

  // Find the reservations for these seats on this trip
  const reservations = await prisma.seatReservation.findMany({
    where: {
      scheduleId: tripId,
      seatTemplateId: { in: seatTemplateIds },
    },
    select: {
      id: true,
      seatTemplateId: true,
      status: true,
      lockedByUserId: true,
    },
  });

  // Only unlock seats that are actually locked
  const lockedIds = reservations
    .filter((r) => r.status === "LOCKED" && (r.lockedByUserId === sessionUser.id || dbUser.role === "ADMIN"))
    .map((r) => r.id);

  const redisLocks = await getSeatLocks(tripId, seatTemplateIds);
  await Promise.all(seatTemplateIds.map(async (seatTemplateId) => {
    const lock = redisLocks.get(seatTemplateId);
    if (lock && (lock.owner === sessionUser.id || dbUser.role === "ADMIN")) {
      await releaseSeatLock(seatLockKey(tripId, seatTemplateId), lock.owner);
    }
  }));

  if (lockedIds.length === 0) {
    return NextResponse.json({
      success: true,
      message: "No locked seats to release",
    });
  }

  await prisma.seatReservation.updateMany({
    where: { id: { in: lockedIds } },
    data: {
      status: "AVAILABLE",
      lockedAt: null,
      lockedUntil: null,
      lockedByUserId: null,
    },
  });
  await invalidateSeatCache(tripId);
  await publishBookingEvent(tripId, "seat_released", { tripId, seatTemplateIds: reservations.filter((reservation) => lockedIds.includes(reservation.id)).map((reservation) => reservation.seatTemplateId) });

  return NextResponse.json({ success: true });
}
