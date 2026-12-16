import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isConductor } from "@/lib/isConductor";
import { conductorBusinessDate } from "@/lib/conductorDate";
import { logRedactedError } from "@rajveer/shared";

const boardSchema = z.object({ bookingId: z.string().trim().min(1).max(100), stopDistanceKm: z.number().nonnegative() });

export async function POST(req: NextRequest) {
  const guard = await isConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = boardSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const booking = await prisma.booking.findUnique({
    where: { id: parsed.data.bookingId },
    include: {
      payment: { select: { status: true } },
      trip: { select: { id: true, busId: true, travelDate: true, journeyState: true } },
      seats: { select: { seatNumber: true } },
      priceBreakdown: { select: { seatNumber: true, fromKm: true, toKm: true } },
    },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  if (guard.user.role !== "SUPER_ADMIN" && !guard.user.assignedBusIds.includes(booking.trip.busId)) {
    return NextResponse.json({ error: "This booking is not assigned to this conductor." }, { status: 403 });
  }
  if (conductorBusinessDate(booking.trip.travelDate) !== conductorBusinessDate()) {
    return NextResponse.json({ error: "Ticket is for a different date." }, { status: 409 });
  }
  if (booking.paymentStatus !== "PAID" || booking.payment?.status !== "PAID") return NextResponse.json({ error: "Ticket is unpaid." }, { status: 409 });
  if (!booking.bookingCode) return NextResponse.json({ error: "Ticket code is unavailable." }, { status: 409 });
  if (booking.status !== "CONFIRMED" || booking.boardedAt) return NextResponse.json({ error: "Ticket has already been used or is not confirmed." }, { status: 409 });
  if (booking.priceBreakdown.some((seat) => parsed.data.stopDistanceKm < (seat.fromKm === null ? 0 : Number(seat.fromKm)) || parsed.data.stopDistanceKm > (seat.toKm === null ? 1_000_000_000 : Number(seat.toKm)))) return NextResponse.json({ error: "Current stop is outside the ticket's pickup-to-drop stretch." }, { status: 409 });
  const savedSeatNumbers = booking.passengerInfo as { seatNumbers?: unknown } | null;
  const seatNumbers = booking.seats.length
    ? booking.seats.map((seat) => seat.seatNumber)
    : Array.isArray(savedSeatNumbers?.seatNumbers) ? savedSeatNumbers.seatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
  if (seatNumbers.length === 0) return NextResponse.json({ error: "No active seats remain on this booking." }, { status: 409 });

  const now = new Date();
  let result: boolean;
  try {
    result = await prisma.$transaction(async (tx) => {
      const updated = await tx.booking.updateMany({
        where: { id: booking.id, status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } }, boardedAt: null },
        data: { status: "BOARDED", boardedAt: now, boardedBy: guard.user.id, scannedById: guard.user.id },
      });
      if (updated.count !== 1) return false;
      await tx.boardingRecord.createMany({
        data: seatNumbers.map((seatNumber) => ({
          bookingId: booking.id,
          seatNumber,
          boardedAt: now,
          boardedBy: guard.user.id,
        })),
      });
      await tx.scanLog.create({
        data: {
          ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
          bookingId: booking.id,
          result: "BOARDED",
          reason: "Conductor marked ticket as boarded",
          scannedBy: guard.user.id,
          ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
        },
      });
      if (booking.trip.journeyState?.status === "UPCOMING") {
        const state = await tx.tripJourneyState.updateMany({
          where: { tripId: booking.tripId, status: "UPCOMING" },
          data: { status: "BOARDING", updatedAt: now },
        });
        if (state.count === 1) {
          await tx.tripStatusHistory.create({
            data: {
              tripId: booking.tripId,
              previousStatus: "UPCOMING",
              status: "BOARDING",
              source: "QR_SCAN",
              actorId: guard.user.id,
              note: "Conductor marked passenger boarded",
            },
          });
        }
      }
      return true;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Ticket has already been boarded." }, { status: 409 });
    }
    logRedactedError("Could not mark conductor ticket as boarded", error);
    return NextResponse.json({ error: "Could not mark ticket as boarded." }, { status: 500 });
  }
  if (!result) return NextResponse.json({ error: "Ticket has already been boarded." }, { status: 409 });
  return NextResponse.json({ success: true, boardedAt: now });
}
