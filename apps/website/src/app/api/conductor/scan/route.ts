import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { verifyTicketQr } from "@/lib/ticket";
import { ticketScanIpLimiter, ticketScanUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { logRedactedError } from "@rajveer/shared";
import { getBoardingState } from "@/lib/boarding";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";
import { getRequiredSecret } from "@/lib/secrets";
import { getCheckingWindow, getCheckingWindowMessage, getCheckingWindowState } from "@rajveer/shared";

export const dynamic = "force-dynamic";

const scanSchema = z.object({ token: z.string().trim().min(1).max(4096), stopDistanceKm: z.number().nonnegative() });

export async function POST(req: NextRequest) {
  const guard = await isConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!hasAllowedMutationOrigin(req)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const limited = await enforceUserAndIpRateLimits(guard.user.id, ticketScanUserLimiter, ticketScanIpLimiter);
  if (limited) return limited;
  const parsed = scanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const token = parsed.data.token;
  try {
  const isQr = token.split(".").length === 3;
  let payload: Awaited<ReturnType<typeof verifyTicketQr>> | null = null;
  if (isQr) {
    try {
      getRequiredSecret("TICKET_QR_SECRET");
    } catch {
      return NextResponse.json({ error: "Ticket QR verification is not configured." }, { status: 503 });
    }
    try {
      payload = await verifyTicketQr(token);
    } catch {
      return NextResponse.json({ valid: false, reason: "Invalid or expired ticket QR." });
    }
  }

  const booking = await prisma.booking.findFirst({
    where: payload ? { id: payload.bookingId } : { OR: [{ id: token }, { bookingCode: token }, { ticketCode: token }] },
    include: {
      user: { select: { name: true, phone: true } },
      payment: { select: { status: true } },
      trip: { include: { bus: true, route: true } },
      seats: { select: { seatNumber: true } },
      priceBreakdown: { select: { seatNumber: true, seatType: true, fromKm: true, toKm: true } },
      boardingRecords: { select: { seatNumber: true, boardedAt: true, boardedBy: true } },
    },
  });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const savedSeatNumbers = booking?.passengerInfo as { seatNumbers?: unknown } | undefined;
  const currentSeatNumbers = booking
    ? booking.seats.length
      ? booking.seats.map((seat) => seat.seatNumber)
      : Array.isArray(savedSeatNumbers?.seatNumbers)
        ? savedSeatNumbers.seatNumbers.filter((seat): seat is string => typeof seat === "string")
        : []
    : [];
  const tripAssignment = booking && guard.user.role !== "SUPER_ADMIN" && !guard.user.assignedBusIds.includes(booking.trip.busId)
    ? await prisma.tripConductor.findUnique({ where: { tripId_conductorId: { tripId: booking.tripId, conductorId: guard.user.id } }, select: { id: true } })
    : null;
  const busAssigned = booking && guard.user.assignedBusIds.includes(booking.trip.busId);
  const tripAssigned = Boolean(tripAssignment);
  const checkingWindow = booking ? getCheckingWindow(booking.trip.departureTime) : null;
  const checkingState = checkingWindow ? getCheckingWindowState(checkingWindow) : "invalid" as const;
  if (booking && !checkingWindow) logRedactedError(`Trip ${booking.tripId} has no valid departure date-time for ticket checking`, new Error("Invalid departure date-time"));
  const outsideWindow = checkingState === "before" || checkingState === "closed" || checkingState === "invalid";
  const reason = !booking ? "Ticket not found"
    : guard.user.role !== "SUPER_ADMIN" && !busAssigned && !tripAssigned ? "Ticket is for a different assigned bus"
    : payload && (
      payload.tripId !== booking.tripId ||
      payload.ticketCode !== booking.bookingCode ||
      [...payload.seatNumbers].sort().join("|") !== [...currentSeatNumbers].sort().join("|")
    ) ? "QR ticket details do not match this booking"
    : booking && outsideWindow ? getCheckingWindowMessage(checkingWindow, checkingState)
    : booking && ["CANCELLED", "REFUNDED", "EXPIRED"].includes(booking.status) ? `Ticket is ${booking.status.toLowerCase()}`
    : booking && (booking.paymentStatus !== "PAID" || booking.payment?.status !== "PAID") ? "Ticket is unpaid"
    : booking && !booking.bookingCode ? "Ticket code is unavailable"
    : booking && getBoardingState({ seatNumbers: currentSeatNumbers, records: booking.boardingRecords, legacyStatus: booking.status, legacyBoardedAt: booking.boardedAt, legacyBoardedBy: booking.boardedBy }).allBoarded ? "Ticket has already been used"
    : booking && booking.priceBreakdown.some((line) => {
      const from = line.fromKm === null ? 0 : Number(line.fromKm);
      const to = line.toKm === null ? 1_000_000_000 : Number(line.toKm);
      return parsed.data.stopDistanceKm < from || parsed.data.stopDistanceKm > to;
    }) ? "Current stop is outside the ticket's pickup-to-drop stretch"
    : booking && booking.status !== "CONFIRMED" && booking.status !== "BOARDED" ? `Ticket is ${booking.status.toLowerCase()}`
    : null;

  if (booking) {
    await prisma.scanLog.create({
      data: {
        ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
        bookingId: booking.id,
        result: reason ? "REJECTED" : "VALIDATED",
        reason,
        scannedBy: guard.user.id,
        ip,
      },
    });
  }

  if (reason || !booking) {
    return NextResponse.json({ valid: false, reason: reason ?? "Ticket not found", ...(booking && outsideWindow ? { opensAt: checkingWindow?.opensAt.toISOString() ?? null, closesAt: checkingWindow?.closesAt.toISOString() ?? null } : {}) });
  }

  const boardingState = getBoardingState({ seatNumbers: currentSeatNumbers, records: booking.boardingRecords, legacyStatus: booking.status, legacyBoardedAt: booking.boardedAt, legacyBoardedBy: booking.boardedBy });

  return NextResponse.json({
    valid: true,
    bookingId: booking.id,
    customerName: booking.user.name,
    phone: booking.user.phone,
    busNumber: booking.trip.bus.busNumber,
    route: { source: booking.trip.route.source, destination: booking.trip.route.destination },
    travelDate: booking.trip.travelDate,
    departureTime: booking.trip.departureTime,
    seats: currentSeatNumbers,
    boardedSeatNumbers: boardingState.boardedSeatNumbers,
    remainingSeatNumbers: boardingState.remainingSeatNumbers,
    boardingBySeat: boardingState.bySeat,
    seatTypes: currentSeatNumbers.map((seatNumber) => ({
      seatNumber,
      type: booking.priceBreakdown.find((line) => line.seatNumber === seatNumber)?.seatType ?? "SEAT",
    })),
    amountPaid: Number(booking.totalAmount),
    paymentStatus: booking.paymentStatus,
    pickup: booking.pickupSnapshot,
    drop: booking.dropSnapshot,
  }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logRedactedError("Could not validate conductor ticket", error);
    return NextResponse.json({ error: "Could not validate ticket." }, { status: 500 });
  }
}
