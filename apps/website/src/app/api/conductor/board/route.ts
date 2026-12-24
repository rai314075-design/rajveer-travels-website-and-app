import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { BoardingConflictError, boardSeatsAtomically, getBoardingState } from "@/lib/boarding";
import { logRedactedError } from "@rajveer/shared";
import { isValidRecordId } from "@/lib/recordId";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";
import { ticketScanIpLimiter, ticketScanUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { getCheckingWindow, getCheckingWindowMessage, getCheckingWindowState } from "@rajveer/shared";

const boardSchema = z.object({ bookingId: z.string().trim().refine(isValidRecordId, "Invalid booking ID"), seatNumber: z.string().trim().min(1).max(20).optional(), stopDistanceKm: z.number().nonnegative() });

export async function POST(req: NextRequest) {
  const guard = await isConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!hasAllowedMutationOrigin(req)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const limited = await enforceUserAndIpRateLimits(guard.user.id, ticketScanUserLimiter, ticketScanIpLimiter);
  if (limited) return limited;
  const parsed = boardSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const booking = await prisma.booking.findUnique({
    where: { id: parsed.data.bookingId },
    include: {
      payment: { select: { status: true } },
      trip: { select: { id: true, busId: true, departureTime: true, journeyState: true } },
      seats: { select: { seatNumber: true } },
      priceBreakdown: { select: { seatNumber: true, fromKm: true, toKm: true } },
      boardingRecords: { select: { seatNumber: true, boardedAt: true, boardedBy: true } },
    },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const busAssigned = guard.user.assignedBusIds.includes(booking.trip.busId);
  const tripAssigned = guard.user.role !== "SUPER_ADMIN" && !busAssigned
    ? await prisma.tripConductor.findUnique({ where: { tripId_conductorId: { tripId: booking.trip.id, conductorId: guard.user.id } }, select: { id: true } })
    : null;
  if (guard.user.role !== "SUPER_ADMIN" && !busAssigned && !tripAssigned) return NextResponse.json({ error: "This booking is not assigned to this conductor." }, { status: 403 });
  const checkingWindow = getCheckingWindow(booking.trip.departureTime);
  if (!checkingWindow) logRedactedError(`Trip ${booking.trip.id} has no valid departure date-time for ticket checking`, new Error("Invalid departure date-time"));
  const checkingState = getCheckingWindowState(checkingWindow);
  if (checkingState !== "open") return NextResponse.json({ error: getCheckingWindowMessage(checkingWindow, checkingState), ...(checkingWindow ? { opensAt: checkingWindow.opensAt.toISOString(), closesAt: checkingWindow.closesAt.toISOString() } : {}) }, { status: 409 });
  if (booking.paymentStatus !== "PAID" || booking.payment?.status !== "PAID") return NextResponse.json({ error: "Ticket is unpaid." }, { status: 409 });
  if (!booking.bookingCode) return NextResponse.json({ error: "Ticket code is unavailable." }, { status: 409 });
  if (booking.status !== "CONFIRMED" && booking.status !== "BOARDED") return NextResponse.json({ error: "Ticket is not confirmed." }, { status: 409 });

  const savedSeatNumbers = booking.passengerInfo as { seatNumbers?: unknown } | null;
  const seatNumbers = booking.seats.length ? booking.seats.map((seat) => seat.seatNumber)
    : Array.isArray(savedSeatNumbers?.seatNumbers) ? savedSeatNumbers.seatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
  if (!seatNumbers.length) return NextResponse.json({ error: "No active seats remain on this booking." }, { status: 409 });
  if (parsed.data.seatNumber && !seatNumbers.includes(parsed.data.seatNumber)) return NextResponse.json({ error: "This seat is not part of the booking." }, { status: 404 });

  const currentState = getBoardingState({ seatNumbers, records: booking.boardingRecords, legacyStatus: booking.status, legacyBoardedAt: booking.boardedAt, legacyBoardedBy: booking.boardedBy });
  const targetSeats = parsed.data.seatNumber ? [parsed.data.seatNumber] : currentState.remainingSeatNumbers;
  if (!targetSeats.length) return NextResponse.json({ error: "Ticket has already been used." }, { status: 409 });
  const outsideStretch = booking.priceBreakdown.some((seat) => targetSeats.includes(seat.seatNumber)
    && (parsed.data.stopDistanceKm < (seat.fromKm === null ? 0 : Number(seat.fromKm)) || parsed.data.stopDistanceKm > (seat.toKm === null ? 1_000_000_000 : Number(seat.toKm))));
  if (outsideStretch) return NextResponse.json({ error: "Current stop is outside the ticket's pickup-to-drop stretch." }, { status: 409 });

  const now = new Date();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const marked = await boardSeatsAtomically(tx, { bookingId: booking.id, seatNumbers: targetSeats, allSeatNumbers: seatNumbers, actorId: guard.user.id, manualReason: "Conductor marked passenger boarded", now });
      await tx.scanLog.create({
        data: {
          ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
          bookingId: booking.id,
          result: marked.allBoarded ? "BOARDED" : "BOARDED_PARTIAL",
          reason: `Conductor marked seat${targetSeats.length === 1 ? "" : "s"} ${targetSeats.join(", ")} boarded`,
          scannedBy: guard.user.id,
          ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
        },
      });
      if (booking.trip.journeyState?.status === "UPCOMING") {
        const state = await tx.tripJourneyState.updateMany({ where: { tripId: booking.tripId, status: "UPCOMING" }, data: { status: "BOARDING", updatedAt: now } });
        if (state.count === 1) await tx.tripStatusHistory.create({ data: { tripId: booking.tripId, previousStatus: "UPCOMING", status: "BOARDING", source: "QR_SCAN", actorId: guard.user.id, note: "Conductor marked passenger boarded" } });
      }
      const records = await tx.boardingRecord.findMany({ where: { bookingId: booking.id }, select: { seatNumber: true, boardedAt: true, boardedBy: true } });
      return { duplicate: false as const, records };
    }, { isolationLevel: "Serializable" });
    const finalState = getBoardingState({ seatNumbers, records: result.records });
    return NextResponse.json({ success: true, boardedAt: now, boardedSeatNumbers: targetSeats, alreadyUsedSeatNumbers: currentState.boardedSeatNumbers, remainingSeatNumbers: finalState.remainingSeatNumbers });
  } catch (error) {
    if (error instanceof BoardingConflictError || error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) return NextResponse.json({ error: "One or more seats have already been boarded. Refresh and retry." }, { status: 409 });
    logRedactedError("Could not mark conductor ticket as boarded", error);
    return NextResponse.json({ error: "Could not mark ticket as boarded." }, { status: 500 });
  }
}
