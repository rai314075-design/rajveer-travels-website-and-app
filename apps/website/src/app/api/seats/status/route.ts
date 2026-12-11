import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import type { ReservationStatus, SeatState } from "@/types/seat";
import { cacheSeatMap, getCachedSeatMap } from "@/lib/redis";
export const dynamic = "force-dynamic";


const statusSchema = z.object({
  tripId: z.string(),
});

/**
 * GET /api/seats/status?tripId=...
 *
 * Returns the current reservation state for every seat template
 * associated with the given trip/schedule.
 */
export async function GET(req: NextRequest) {
  // Status endpoint is public; anyone can check seat availability.
  // No auth required for read-only access.
  const { searchParams } = new URL(req.url);
  const tripId = searchParams.get("tripId");

  if (!tripId) {
    return NextResponse.json(
      { error: "Missing tripId query parameter" },
      { status: 400 }
    );
  }

  const cached = await getCachedSeatMap<{
    tripId: string;
    seats: SeatState[];
    baseFare: number;
    totalSeats: number;
    availableSeats: number;
    remainingSeats: number;
  }>(tripId);
  if (cached) {
    return NextResponse.json(cached, {
      headers: { "Cache-Control": "public, max-age=2, stale-while-revalidate=5" },
    });
  }

  const parsed = statusSchema.safeParse({ tripId });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Verify the trip exists
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, busId: true, fare: true, seats: { select: { seatNumber: true, status: true, lockedUntil: true } } },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  const legacySeats = new Map(trip.seats.map((seat) => [seat.seatNumber, seat]));
  const now = new Date();

  // Fetch seat templates + their reservations in one query
  const seatTemplates = await prisma.seatTemplate.findMany({
    where: {
      vehicle: {
        trips: {
          some: { id: tripId },
        },
      },
    },
    select: {
      id: true,
      seatNumber: true,
      type: true,
      addOn: true,
      deck: true,
      rowSpan: true,
      colSpan: true,
      xPosition: true,
      yPosition: true,
      reservations: {
        where: { scheduleId: tripId },
        select: {
          status: true,
          bookingId: true,
          lockedAt: true,
          lockedUntil: true,
        },
      },
    },
  });

  // Build the response payload expected by the UI
  const seats = seatTemplates.flatMap((tpl): SeatState[] => {
    const res = tpl.reservations[0];
    const legacySeat = legacySeats.get(tpl.seatNumber);
    const legacyLocked = legacySeat?.status === "LOCKED" && legacySeat.lockedUntil !== null && legacySeat.lockedUntil > now;
    if (legacySeat?.status === "BOOKED" || legacyLocked) {
      return [{
        seatTemplateId: tpl.id,
        seatNumber: tpl.seatNumber,
        type: tpl.type,
        baseFare: Number(trip.fare),
        addOn: Number(tpl.addOn),
        amount: Number(trip.fare) + Number(tpl.addOn),
        deck: tpl.deck,
        status: legacySeat.status === "BOOKED" ? "BOOKED" : "LOCKED",
        lockedAt: null,
        lockedUntil: legacySeat.lockedUntil?.toISOString() ?? null,
        bookingId: null,
        rowSpan: tpl.rowSpan,
        colSpan: tpl.colSpan,
        xPosition: tpl.xPosition,
        yPosition: tpl.yPosition,
      }];
    }
    if (!res) {
      // Defensive: if no reservation row exists, treat as AVAILABLE
      return [
        {
          seatTemplateId: tpl.id,
          seatNumber: tpl.seatNumber,
          type: tpl.type,
          baseFare: Number(trip.fare),
          addOn: Number(tpl.addOn),
          amount: Number(trip.fare) + Number(tpl.addOn),
          deck: tpl.deck,
          status: "AVAILABLE" as ReservationStatus,
          lockedAt: null,
          lockedUntil: null,
          rowSpan: tpl.rowSpan,
          colSpan: tpl.colSpan,
          xPosition: tpl.xPosition,
          yPosition: tpl.yPosition,
        },
      ];
    }

    const isExpired = ["LOCKED", "PAYMENT_PENDING"].includes(res.status) && res.lockedUntil !== null && res.lockedUntil <= now;
    return [
      {
        seatTemplateId: tpl.id,
        seatNumber: tpl.seatNumber,
        type: tpl.type,
        baseFare: Number(trip.fare),
        addOn: Number(tpl.addOn),
        amount: Number(trip.fare) + Number(tpl.addOn),
        deck: tpl.deck,
        status: isExpired ? "AVAILABLE" : res.status as ReservationStatus,
        lockedAt: isExpired ? null : res.lockedAt ? res.lockedAt.toISOString() : null,
        lockedUntil: isExpired ? null : res.lockedUntil ? res.lockedUntil.toISOString() : null,
        bookingId: res.bookingId,
        rowSpan: tpl.rowSpan,
        colSpan: tpl.colSpan,
        xPosition: tpl.xPosition,
        yPosition: tpl.yPosition,
      },
    ];
  });

  const availableSeats = seats.filter((seat) => seat.status === "AVAILABLE").length;
  const payload = {
    tripId,
    baseFare: Number(trip.fare),
    seats,
    totalSeats: seats.length,
    availableSeats,
    remainingSeats: availableSeats,
  };
  await cacheSeatMap(tripId, payload);
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, max-age=2, stale-while-revalidate=5" },
  });
}
