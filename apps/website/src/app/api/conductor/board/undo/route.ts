import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { ticketScanIpLimiter, ticketScanUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { undoBoardedSeat } from "@/lib/boarding";
import { logRedactedError } from "@rajveer/shared";
import { isValidRecordId } from "@/lib/recordId";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";

const schema = z.object({ bookingId: z.string().trim().refine(isValidRecordId, "Invalid booking ID"), seatNumber: z.string().trim().min(1).max(20) });

export async function POST(request: NextRequest) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!hasAllowedMutationOrigin(request)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const limited = await enforceUserAndIpRateLimits(guard.user.id, ticketScanUserLimiter, ticketScanIpLimiter);
  if (limited) return limited;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid boarding undo request." }, { status: 400 });
  const booking = await prisma.booking.findUnique({ where: { id: parsed.data.bookingId }, select: { id: true, trip: { select: { id: true, busId: true } } } });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const busAssigned = guard.user.assignedBusIds.includes(booking.trip.busId);
  const tripAssigned = guard.user.role !== "SUPER_ADMIN" && !busAssigned
    ? await prisma.tripConductor.findUnique({ where: { tripId_conductorId: { tripId: booking.trip.id, conductorId: guard.user.id } }, select: { id: true } })
    : null;
  if (guard.user.role !== "SUPER_ADMIN" && !busAssigned && !tripAssigned) return NextResponse.json({ error: "This booking is not assigned to this conductor." }, { status: 404 });

  const now = new Date();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const record = await tx.boardingRecord.findUnique({ where: { bookingId_seatNumber: { bookingId: booking.id, seatNumber: parsed.data.seatNumber } } });
      if (!record) return { tooLate: false, result: { removed: false as const, reason: "NOT_BOARDED" as const } };
      if (now.getTime() - record.boardedAt.getTime() > 5 * 60_000) return { tooLate: true, result: { removed: false as const, reason: "TOO_LATE" as const } };
      return { tooLate: false, result: await undoBoardedSeat(tx, { bookingId: booking.id, seatNumber: parsed.data.seatNumber, actorId: guard.user.id, actorRole: guard.user.role, reason: "Conductor undo within five-minute window", ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, now }) };
    }, { isolationLevel: "Serializable" });
    if (result.tooLate) return NextResponse.json({ error: "Conductor undo is allowed only within five minutes. Ask an administrator." }, { status: 409 });
    if (!result.result.removed) return NextResponse.json({ error: "This passenger is not currently marked as boarded." }, { status: 409 });
    return NextResponse.json({ success: true, bookingId: booking.id, seatNumber: parsed.data.seatNumber });
  } catch (error) {
    logRedactedError("Could not undo conductor boarding", error);
    return NextResponse.json({ error: "Could not undo boarding." }, { status: 500 });
  }
}
