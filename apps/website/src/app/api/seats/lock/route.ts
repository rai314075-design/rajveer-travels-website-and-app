import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { invalidateSeatCache } from "@/lib/redis";
import { seatHoldIpLimiter, seatHoldUserLimiter, RateLimiter } from "@/lib/rate-limiter";
import { publishBookingEvent } from "@/lib/bookingEvents";
import { logRedactedError, SEAT_LOCK_MINUTES } from "@rajveer/shared";
import { calculateFare } from "@/lib/calculateFare";

export const dynamic = "force-dynamic";

const lockSchema = z.object({
  tripId: z.string(),
  seatTemplateIds: z.array(z.string()).min(1).max(6).optional(),
  seatNo: z.string().min(1).optional(),
  pickupId: z.string().optional(),
  dropId: z.string().optional(),
}).refine((value) => value.seatTemplateIds?.length || value.seatNo, {
  message: "seatTemplateIds or seatNo is required",
});

export async function GET(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Log in to continue booking" }, { status: 401 });
  const tripId = req.nextUrl.searchParams.get("tripId") ?? "";
  const seatTemplateIds = [...new Set((req.nextUrl.searchParams.get("seatTemplateIds") ?? "").split(",").filter(Boolean))];
  if (!tripId || !seatTemplateIds.length || seatTemplateIds.length > 6) {
    return NextResponse.json({ error: "Trip and selected seats are required." }, { status: 400 });
  }
  const reservations = await prisma.seatReservation.findMany({
    where: { scheduleId: tripId, seatTemplateId: { in: seatTemplateIds }, status: "LOCKED", lockedByUserId: sessionUser.id },
    select: { seatTemplateId: true, lockedUntil: true },
  });
  const now = new Date();
  if (reservations.length !== seatTemplateIds.length || reservations.some((reservation) => !reservation.lockedUntil || reservation.lockedUntil <= now)) {
    return NextResponse.json({ error: "Your seat hold expired. Select the seats again." }, { status: 409 });
  }
  const expiresAt = new Date(Math.min(...reservations.map((reservation) => reservation.lockedUntil!.getTime())));
  return NextResponse.json({ expiresAt: expiresAt.toISOString() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/seats/lock
 *
 * Locks the requested seats for the shared seat hold period so the user can proceed to
 * payment without someone else grabbing them.
 *
 * Concurrency safety:
 * Prisma.$transaction with an explicit async tx callback ensures the
 * Availability checks and reservation inserts run in one ACID unit. Advisory
 * transaction locks serialize competing requests for the same trip and seat.
 */
export async function POST(req: NextRequest) {
  // Authenticate — only logged-in users can hold locks
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    return NextResponse.json({ error: "Log in to lock seats" }, { status: 401 });
  }
  const [ipRate, userRate] = await Promise.all([
    seatHoldIpLimiter.limit(),
    seatHoldUserLimiter.limit(sessionUser.id),
  ]);
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, role: true },
  });
  if (!dbUser) {
    return NextResponse.json({ error: "User profile not found" }, { status: 404 });
  }

  // Validate the request body
  const body = await req.json().catch(() => null);
  const parsed = lockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { tripId } = parsed.data;

  // Ensure the trip exists
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      departureTime: true,
      baseFare: true,
      journeyState: { select: { status: true } },
      bus: { include: { routePoints: true } },
      vehicle: { select: { seatTemplates: { select: { id: true, seatNumber: true, type: true } } } },
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (trip.departureTime <= new Date() || trip.journeyState?.status === "COMPLETED") return NextResponse.json({ error: "This trip has ended and is read-only" }, { status: 409 });
  const seatTemplateIds = parsed.data.seatTemplateIds ?? trip.vehicle?.seatTemplates
    .filter((template) => template.seatNumber === parsed.data.seatNo)
    .map((template) => template.id) ?? [];
  if (!seatTemplateIds.length) {
    return NextResponse.json({ error: "Seat not found on this trip" }, { status: 404 });
  }
  if (new Set(seatTemplateIds).size !== seatTemplateIds.length) return NextResponse.json({ error: "Seat selections must be unique" }, { status: 400 });
  let fareQuote: { farePerSeat: number; totalAmount: number; distanceKm: number } | null = null;
  if (trip.bus.routePoints.length && parsed.data.pickupId && parsed.data.dropId) {
    const seatTypes = seatTemplateIds.map((id) => trip.vehicle?.seatTemplates.find((template) => template.id === id)?.type);
    if (seatTypes.some((type) => !type)) return NextResponse.json({ error: "One or more selected seats are invalid" }, { status: 404 });
    try {
      const quote = calculateFare(trip, parsed.data.pickupId, parsed.data.dropId, seatTemplateIds.length, seatTypes as string[]);
      fareQuote = { farePerSeat: quote.farePerSeat, totalAmount: quote.totalAmount, distanceKm: quote.distanceKm };
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Could not calculate fare" }, { status: 409 });
    }
  }

  // Use a Prisma transaction to atomically check + lock the seats.
  // This prevents race conditions when multiple users target the same seats.
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + SEAT_LOCK_MINUTES * 60 * 1000);
  const lockOwner = sessionUser.id;
  let result: { lockedUntil: string };
  const transactionStartedAt = performance.now();
  try {
    result = await prisma.$transaction(async (tx) => {
    const templates = (await tx.seatTemplate.findMany({
      where: {
        id: { in: seatTemplateIds },
        vehicle: { trips: { some: { id: tripId } } },
      },
      select: { id: true, seatNumber: true },
    })).sort((a, b) => a.seatNumber.localeCompare(b.seatNumber));
    if (templates.length !== new Set(seatTemplateIds).size) {
      throw new Error("One or more selected seats are invalid");
    }
    const points = trip.bus.routePoints;
    if (points.length && (!parsed.data.pickupId || !parsed.data.dropId)) throw new Error("Choose a pickup and drop point first");
    const pickup = points.find((point) => point.id === parsed.data.pickupId && point.type === "PICKUP");
    const drop = points.find((point) => point.id === parsed.data.dropId && point.type === "DROP");
    if (points.length && (!pickup || !drop)) throw new Error("Invalid pickup or drop point");
    const fromKm = pickup ? Number(pickup.distanceFromStartKm) : 0;
    const toKm = drop ? Number(drop.distanceFromStartKm) : 1_000_000_000;
    if (toKm <= fromKm) throw new Error("Drop point must be after pickup point");
    // Acquire all per-seat transaction locks in a stable order, then make the
    // availability checks and reservation insert as batched queries.
    const seatNumbers = [...new Set(templates.map((template) => template.seatNumber))].sort();
    if (seatNumbers.length) {
      await tx.$executeRaw(Prisma.sql`
        SELECT pg_advisory_xact_lock(hashtext(${tripId}), hashtext(seat_number))
        FROM unnest(ARRAY[${Prisma.join(seatNumbers)}]::text[]) AS seats(seat_number)
        ORDER BY seat_number
      `);
    }

    const [bookingSeats, reservations, legacySeats] = await Promise.all([
      tx.bookingSeat.findMany({
        where: { tripId, seatNumber: { in: seatNumbers }, booking: { status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "BOARDED"] } } },
        select: { seatNumber: true, fromKm: true, toKm: true },
      }),
      tx.seatReservation.findMany({
        where: {
          scheduleId: tripId,
          seatTemplateId: { in: templates.map((template) => template.id) },
          OR: [
            { status: { in: ["LOCKED", "PAYMENT_PENDING"] }, lockedUntil: { gt: now } },
            { status: "BOOKED", booking: { is: { status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "BOARDED"] } } } },
          ],
        },
        select: { seatTemplateId: true, fromKm: true, toKm: true },
      }),
      tx.seat.findMany({
        where: { tripId, seatNumber: { in: seatNumbers }, status: { in: ["BOOKED", "LOCKED"] } },
        select: { seatNumber: true, status: true, lockedUntil: true, booking: { select: { status: true } } },
      }),
    ]);

    const reservedSeatIds = new Set(reservations.filter((reservation) =>
      reservation.fromKm === null || reservation.toKm === null ||
      (fromKm < Number(reservation.toKm) && toKm > Number(reservation.fromKm))
    ).map((reservation) => reservation.seatTemplateId));
    const blockedSeatNumbers = new Set(bookingSeats.filter((seat) =>
      seat.fromKm === null || seat.toKm === null ||
      (fromKm < Number(seat.toKm) && toKm > Number(seat.fromKm))
    ).map((seat) => seat.seatNumber));
    for (const seat of legacySeats) {
      const blockingBooking = seat.booking?.status == null || ["CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "BOARDED"].includes(seat.booking.status);
      if ((seat.status === "LOCKED" && seat.lockedUntil && seat.lockedUntil > now) || (seat.status === "BOOKED" && blockingBooking)) blockedSeatNumbers.add(seat.seatNumber);
    }
    if (templates.some((template) => reservedSeatIds.has(template.id) || blockedSeatNumbers.has(template.seatNumber))) {
      throw new Error("This seat is not available for this stretch, please choose another seat");
    }

    await tx.seatReservation.createMany({
      data: templates.map((template) => ({
        scheduleId: tripId,
        seatTemplateId: template.id,
        status: "LOCKED" as const,
        lockedAt: now,
        lockedUntil,
        lockedByUserId: lockOwner,
        fromKm,
        toKm,
      })),
    });

      return { lockedUntil: lockedUntil.toISOString() };
    }, { maxWait: 5000, timeout: 10000 });
    console.info(`[seat-lock-timing] tripId=${tripId} elapsedMs=${(performance.now() - transactionStartedAt).toFixed(1)}`);
    await invalidateSeatCache(tripId);
    await publishBookingEvent(tripId, "seat_held", { tripId, seatTemplateIds, holdExpiresAt: result.lockedUntil });
  } catch (error) {
    console.error("Seat lock transaction failed", {
      code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
      message: error instanceof Error ? error.message : String(error),
      meta: error instanceof Prisma.PrismaClientKnownRequestError ? error.meta : undefined,
      elapsedMs: Number((performance.now() - transactionStartedAt).toFixed(1)),
    });
    if (error instanceof Error && (error.message.includes("not available") || error.message.includes("invalid") || error.message.includes("Choose a") || error.message.includes("Drop point"))) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "One or more seats have already been taken. Please choose different seats." }, { status: 409 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2028", "P2034"].includes(error.code)) {
      return NextResponse.json({ error: "Seat locking is temporarily unavailable. Please try again." }, { status: 503 });
    }
    logRedactedError("Unable to lock seats", error);
    return NextResponse.json({ error: "Unable to lock seats" }, { status: 500 });
  }

  const response = NextResponse.json(
    {
      success: true,
      message: `Seats held for ${SEAT_LOCK_MINUTES} minutes`,
      lockedUntil: result.lockedUntil,
      expiresAt: result.lockedUntil,
      fare: fareQuote,
    },
    { status: 200 }
  );
  Object.entries(ipRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
