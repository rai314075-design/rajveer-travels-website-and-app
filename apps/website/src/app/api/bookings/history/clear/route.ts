import { NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { bookingHistoryHideLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getHistoryDeleteEligibility, HISTORY_DELETE_STATUSES } from "@/lib/bookingHistoryEligibility";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to remove bookings from your history." }, { status: 401 });

  const limit = await bookingHistoryHideLimiter.limit(user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);

  try {
    const now = new Date();
    const bookings = await prisma.booking.findMany({
      where: { userId: user.id, hiddenByUserAt: null, status: { in: [...HISTORY_DELETE_STATUSES] } },
      select: { id: true, status: true, trip: { select: { arrivalTime: true, departureTime: true } } },
    });
    const eligible = bookings.filter((booking) => getHistoryDeleteEligibility(booking, booking.trip, now).eligible);
    if (eligible.length === 0) return NextResponse.json({ success: true, count: 0 }, { headers: { "Cache-Control": "no-store" } });

    const cutoff = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const count = await prisma.$transaction(async (tx) => {
      let hiddenCount = 0;
      for (const booking of eligible) {
        const updated = await tx.booking.updateMany({
          where: {
            id: booking.id,
            userId: user.id,
            hiddenByUserAt: null,
            status: { in: [...HISTORY_DELETE_STATUSES] },
            trip: { is: { arrivalTime: { lt: cutoff } } },
          },
          data: { hiddenByUserAt: now },
        });
        if (updated.count === 0) continue;
        await tx.bookingAuditLog.create({
          data: { bookingId: booking.id, userId: user.id, action: "USER_BOOKING_HISTORY_HIDDEN", metadata: { hiddenAt: now.toISOString(), source: "clear_old_history" } },
        });
        hiddenCount += 1;
      }
      return hiddenCount;
    });
    return NextResponse.json({ success: true, count }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logRedactedError("Could not clear old booking history", error);
    return NextResponse.json({ error: "Could not clear old booking history." }, { status: 500 });
  }
}
