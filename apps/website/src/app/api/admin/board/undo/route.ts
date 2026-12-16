import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";
import { undoBoardedSeat } from "@/lib/boarding";
import { logRedactedError } from "@rajveer/shared";
import { isValidRecordId } from "@/lib/recordId";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";

const schema = z.object({ bookingId: z.string().trim().refine(isValidRecordId, "Invalid booking ID"), seatNumber: z.string().trim().min(1).max(20), reason: z.string().trim().min(3).max(300) });

export async function POST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!hasAllowedMutationOrigin(request)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const limited = await adminLimiter.limit(guard.user.id);
  if (!limited.success) return RateLimiter.createRateLimitResponse(limited);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Booking, seat, and reason are required." }, { status: 400 });
  const booking = await prisma.booking.findFirst({ where: { id: parsed.data.bookingId, ...ownedBookingWhere(guard.user) }, select: { id: true } });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const now = new Date();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const undone = await undoBoardedSeat(tx, { bookingId: booking.id, seatNumber: parsed.data.seatNumber, actorId: guard.user.id, actorRole: guard.user.role, reason: parsed.data.reason, ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, now });
      return undone.removed;
    }, { isolationLevel: "Serializable" });
    if (!result) return NextResponse.json({ error: "This passenger is not currently marked as boarded." }, { status: 409 });
    return NextResponse.json({ success: true, bookingId: booking.id, seatNumber: parsed.data.seatNumber });
  } catch (error) {
    logRedactedError("Could not undo admin boarding", error);
    return NextResponse.json({ error: "Could not undo boarding." }, { status: 500 });
  }
}
