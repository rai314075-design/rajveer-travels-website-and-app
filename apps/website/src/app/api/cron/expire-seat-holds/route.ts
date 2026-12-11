import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { invalidateSeatCache, releaseSeatLocks, seatLockKey } from "@/lib/redis";
import { publishBookingEvent } from "@/lib/bookingEvents";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const expired = await prisma.seatReservation.findMany({
    where: { status: { in: ["LOCKED", "PAYMENT_PENDING"] }, lockedUntil: { lte: now } },
    take: 500,
    select: { id: true, scheduleId: true, seatTemplateId: true, bookingId: true, lockedByUserId: true },
  });
  if (!expired.length) return NextResponse.json({ success: true, released: 0 });

  const ids = expired.map((row) => row.id);
  const bookingIds = [...new Set(expired.flatMap((row) => row.bookingId ? [row.bookingId] : []))];
  const changed = await prisma.$transaction(async (tx) => {
    const result = await tx.seatReservation.updateMany({
      where: { id: { in: ids }, status: { in: ["LOCKED", "PAYMENT_PENDING"] }, lockedUntil: { lte: now } },
      data: { status: "AVAILABLE", bookingId: null, lockedAt: null, lockedUntil: null, lockedByUserId: null },
    });
    if (bookingIds.length) {
      await tx.booking.updateMany({
        where: { id: { in: bookingIds }, status: "PENDING", paymentStatus: "UNPAID" },
        data: { status: "EXPIRED", holdExpiresAt: null },
      });
      await tx.seat.updateMany({
        where: { bookingId: { in: bookingIds }, status: "BOOKED" },
        data: { status: "AVAILABLE", bookingId: null },
      });
      await tx.payment.updateMany({ where: { bookingId: { in: bookingIds }, status: "CREATED" }, data: { status: "FAILED", failureCode: "SEAT_HOLD_EXPIRED", failureDescription: "The ten-minute seat hold expired." } });
      await tx.bookingAuditLog.createMany({ data: bookingIds.map((bookingId) => ({ bookingId, action: "SEAT_HOLD_EXPIRED", metadata: { expiredAt: now.toISOString() } })) });
    }
    return result.count;
  }, { isolationLevel: "Serializable" });

  const byTrip = new Map<string, typeof expired>();
  for (const item of expired) byTrip.set(item.scheduleId, [...(byTrip.get(item.scheduleId) ?? []), item]);
  await Promise.all([...byTrip].map(async ([tripId, rows]) => {
    await invalidateSeatCache(tripId);
    await publishBookingEvent(tripId, "seat_released", { tripId, seatTemplateIds: rows.map((row) => row.seatTemplateId) });
    const owners = new Map<string, string[]>();
    for (const row of rows) if (row.lockedByUserId) owners.set(row.lockedByUserId, [...(owners.get(row.lockedByUserId) ?? []), seatLockKey(tripId, row.seatTemplateId)]);
    await Promise.all([...owners].map(([owner, keys]) => releaseSeatLocks(keys, owner)));
  }));
  return NextResponse.json({ success: true, released: changed, checked: expired.length });
}
