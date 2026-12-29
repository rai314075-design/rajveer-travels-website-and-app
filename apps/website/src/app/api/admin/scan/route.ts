import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { verifyTicketQr } from "@/lib/ticket";
import { ownedBookingWhere } from "@/lib/ownership";
import { ticketScanIpLimiter, ticketScanUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { boardSeatsAtomically, getBoardingState } from "@/lib/boarding";
import { BoardingConflictError } from "@/lib/boarding";
import { Prisma } from "@prisma/client";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";
import { getRequiredSecret } from "@/lib/secrets";
import { getCheckingWindow, getCheckingWindowMessage, getCheckingWindowState } from "@rajveer/shared";

export const dynamic = "force-dynamic";

const scanSchema = z.object({
  ticketCode: z.string().trim().min(1).max(4096),
  tripId: z.string().trim().optional(),
  manualReason: z.string().trim().max(500).optional(),
});

function scanIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

async function writeScanLog(input: {
  ticketCode: string;
  bookingId?: string;
  result: string;
  reason: string;
  scannedBy: string;
  ip: string | null;
}) {
  await prisma.scanLog.create({ data: input });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });
  if (!hasAllowedMutationOrigin(req)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const limited = await enforceUserAndIpRateLimits(auth.user.id, ticketScanUserLimiter, ticketScanIpLimiter);
  if (limited) return limited;

  const parsed = scanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const submittedValue = parsed.data.ticketCode;
  const isQrPayload = submittedValue.split(".").length === 3;
  const ip = scanIp(req);
  let qrPayload: Awaited<ReturnType<typeof verifyTicketQr>> | null = null;

  if (isQrPayload) {
    try {
      getRequiredSecret("TICKET_QR_SECRET");
    } catch {
      return NextResponse.json({ error: "Ticket QR verification is not configured" }, { status: 503 });
    }
    try {
      qrPayload = await verifyTicketQr(submittedValue);
    } catch {
      await writeScanLog({
        ticketCode: "INVALID_QR",
        result: "REJECTED",
        reason: "Invalid or expired QR ticket",
        scannedBy: auth.user.id,
        ip,
      });
      return NextResponse.json({ error: "Invalid or expired QR ticket" }, { status: 400 });
    }
  } else if (!parsed.data.tripId || !parsed.data.manualReason?.trim()) {
    return NextResponse.json({ error: "Select a trip and enter a manual check-in reason" }, { status: 400 });
  }

  const booking = await prisma.booking.findFirst({
    where: { ...(qrPayload ? { id: qrPayload.bookingId } : { OR: [{ bookingCode: submittedValue }, { ticketCode: submittedValue }] }), ...ownedBookingWhere(auth.user) },
    include: {
      user: { select: { name: true, phone: true } },
      payment: { select: { status: true } },
      trip: { include: { bus: true, route: true, journeyState: true } },
      seats: { select: { seatNumber: true } },
      boardingRecords: { select: { seatNumber: true, boardedAt: true, boardedBy: true } },
    },
  });

  if (!booking) {
    await writeScanLog({
      ticketCode: qrPayload?.ticketCode ?? submittedValue,
      result: "REJECTED",
      reason: "Ticket not found",
      scannedBy: auth.user.id,
      ip,
    });
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const seatNumbers = booking.seats.map((seat) => seat.seatNumber);
  const reject = async (reason: string, result = "REJECTED") => {
    await writeScanLog({
      ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
      bookingId: booking.id,
      result,
      reason,
      scannedBy: auth.user.id,
      ip,
    });
    return NextResponse.json({ error: reason }, { status: 409 });
  };

  if (qrPayload) {
    const qrSeats = [...qrPayload.seatNumbers].sort();
    const currentSeats = [...seatNumbers].sort();
    if (
      qrPayload.tripId !== booking.tripId ||
      qrPayload.ticketCode !== booking.bookingCode ||
      qrSeats.length !== currentSeats.length ||
      qrSeats.some((seat, index) => seat !== currentSeats[index])
    ) {
      return reject("QR ticket details do not match this booking");
    }
  } else if (parsed.data.tripId !== booking.tripId) {
    return reject("Ticket does not belong to the selected trip");
  }

  const boardingState = getBoardingState({ seatNumbers, records: booking.boardingRecords, legacyStatus: booking.status, legacyBoardedAt: booking.boardedAt, legacyBoardedBy: booking.boardedBy });
  if (boardingState.allBoarded) return reject("Ticket has already been used", "DUPLICATE");
  if (booking.status !== "CONFIRMED" && booking.status !== "BOARDED") {
    return reject(`Ticket is ${booking.status.toLowerCase()}`);
  }
  if (booking.paymentStatus !== "PAID" || booking.payment?.status !== "PAID") {
    return reject("Ticket is unpaid");
  }
  if (booking.trip.journeyState?.status === "COMPLETED") {
    return reject("Trip has already completed");
  }
  const checkingWindow = getCheckingWindow(booking.trip.departureTime);
  const checkingState = getCheckingWindowState(checkingWindow);
  if (checkingState !== "open") {
    return reject(getCheckingWindowMessage(checkingWindow, checkingState));
  }
  if (seatNumbers.length === 0) {
    return reject("No booked seats were found for this ticket");
  }

  const now = new Date();
  const manualReason = qrPayload ? null : parsed.data.manualReason!.trim();
  let boarded: "STATE_MISSING" | "BOARDED_PARTIAL" | "BOARDED";
  try {
  boarded = await prisma.$transaction(async (tx) => {
    const journeyState = await tx.tripJourneyState.findUnique({
      where: { tripId: booking.tripId },
    });
    if (!journeyState) return "STATE_MISSING" as const;

    const boardResult = await boardSeatsAtomically(tx, { bookingId: booking.id, seatNumbers: boardingState.remainingSeatNumbers, allSeatNumbers: seatNumbers, actorId: auth.user.id, manualReason, now });
    await tx.scanLog.create({
      data: {
        ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
        bookingId: booking.id,
        result: boardResult.allBoarded ? "BOARDED" : "BOARDED_PARTIAL",
        reason: `${manualReason ?? "Signed QR ticket"}; boarded seats ${boardingState.remainingSeatNumbers.join(", ")}`,
        scannedBy: auth.user.id,
        ip,
      },
    });
    if (journeyState.status === "UPCOMING") {
      const stateUpdate = await tx.tripJourneyState.updateMany({
        where: { id: journeyState.id, status: "UPCOMING" },
        data: { status: "BOARDING", updatedAt: now },
      });
      if (stateUpdate.count === 1) {
        await tx.tripStatusHistory.create({
          data: {
            tripId: booking.tripId,
            previousStatus: "UPCOMING",
            status: "BOARDING",
            source: "QR_SCAN",
            actorId: auth.user.id,
            note: "Passenger boarding scanned",
          },
        });
      }
    }
    return boardResult.allBoarded ? "BOARDED" as const : "BOARDED_PARTIAL" as const;
  }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof BoardingConflictError || error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
      return reject("One or more seats have already been boarded. Refresh and retry.", "DUPLICATE");
    }
    throw error;
  }

  if (boarded === "STATE_MISSING") return reject("Trip status is unavailable. Please contact an administrator.");

  const passengerInfo = booking.passengerInfo;
  const passengerName =
    passengerInfo && typeof passengerInfo === "object" && "name" in passengerInfo &&
    typeof passengerInfo.name === "string"
      ? passengerInfo.name
      : booking.user.name;

  return NextResponse.json({
    success: true,
    message: boardingState.boardedSeatNumbers.length ? `Remaining passengers checked in; already used seats: ${boardingState.boardedSeatNumbers.join(", ")}` : "Passenger checked in successfully",
    passenger: passengerName,
    phone: booking.user.phone,
    seatNumber: seatNumbers.join(", "),
    boardedSeatNumbers: [...boardingState.boardedSeatNumbers, ...boardingState.remainingSeatNumbers],
    trip: {
      bus: { busNumber: booking.trip.bus.busNumber },
      route: {
        source: booking.trip.route.source,
        destination: booking.trip.route.destination,
      },
    },
  });
}
