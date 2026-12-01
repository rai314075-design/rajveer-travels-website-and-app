import { NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { BookingListSchema, CreateBookingResponseSchema, CreateBookingSchema, toJsonRow } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { getRedis, getSeatLocks, invalidateSeatCache } from "@/lib/redis";
import { bookingCreateLimiter, RateLimiter } from "@/lib/rate-limiter";
import { nanoid } from "nanoid";
import { BookingStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

class BookingRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * GET /api/bookings - Get user's booking history
 * User-specific data uses no-cache to ensure accuracy
 */
export const revalidate = 0;
export async function GET(req: Request) {
  try {
    const sessionUser = await getCustomSession();
    if (!sessionUser) return NextResponse.json({ error: "Log in to view bookings" }, { status: 401 });

    const url = new URL(req.url);
    // Optional status filter: 'CANCELLED', 'REFUNDED', or 'ALL' to include pending/confirmed too.
    const status = url.searchParams.get("status") as string | null;
    const validStatus = status && status !== "ALL" && Object.values(BookingStatus).includes(status as BookingStatus)
      ? (status as BookingStatus)
      : null;

    const client = prisma;

    const rows = await client.booking.findMany({
      where: {
        userId: sessionUser.id,
        ...(validStatus ? { status: { in: [validStatus] } } : {}),
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        payment: { select: { status: true } },
        totalAmount: true,
        createdAt: true,
        passengerInfo: true,
        trip: {
          select: {
            departureTime: true,
            arrivalTime: true,
            bus: { select: { busNumber: true, ownerPhone: true, pickupLocation: true, dropLocation: true } },
            route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
          },
        },
      },
    });
    const jsonRows = toJsonRow(rows);
    if (status === "ALL") {
      // Keep the generic wrapper so other consumers aren't surprised by shape changes;
      // the frontend layer unwraps the array itself.
      return NextResponse.json({ items: jsonRows }, { headers: { 'Cache-Control': 'private, no-cache, must-revalidate' } });
    }
    return NextResponse.json(jsonRows, { headers: { 'Cache-Control': 'private, no-cache, must-revalidate' } });
  } catch (error) {
    console.error("Unable to load bookings", error);
    return NextResponse.json({ error: "Unable to load bookings" }, { status: 500 });
  }
}

/**
 * POST /api/bookings - Create a new booking
 * Rate-limited: 20 bookings per minute per IP/user
 * Uses global Prisma transaction pool
 */
export async function POST(req: Request) {
  // Apply rate limiting
  const rateResult = await bookingCreateLimiter.limit();
  if (!rateResult.success) {
    return RateLimiter.createRateLimitResponse(rateResult);
  }

  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Please log in to book a ticket" }, { status: 401 });
  if (!sessionUser.emailVerified || !sessionUser.phoneVerified) {
    return NextResponse.json({ error: "Verify your email and phone before booking a ticket." }, { status: 403 });
  }

  const parsed = CreateBookingSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const idempotencyKey = req.headers.get("Idempotency-Key")?.trim();
  if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "A valid Idempotency-Key header is required." }, { status: 400 });
  }

  try {
    const client = prisma;
    const prior = await client.booking.findFirst({
      where: { userId: sessionUser.id, idempotencyKey },
      include: { trip: { include: { bus: true } } },
    });
    if (prior) {
      return NextResponse.json({
        bookingId: prior.id,
        ticketCode: prior.ticketCode,
        status: prior.status,
        total: Number(prior.totalAmount),
        seats: prior.passengerInfo,
        ownerName: prior.trip.bus.operator,
        ownerPhone: prior.trip.bus.ownerPhone,
        message: "Booking already created. Continue to payment.",
      }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    const redisLocks = await getSeatLocks(parsed.data.tripId, parsed.data.seatTemplateIds);
    if (getRedis() && parsed.data.seatTemplateIds.some((seatTemplateId) => redisLocks.get(seatTemplateId)?.owner !== sessionUser.id)) {
      return NextResponse.json({ error: "Your seat lock has expired. Select the seats again." }, { status: 409 });
    }

    const result = await client.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({
        where: { id: parsed.data.tripId },
        include: { bus: true, route: true, vehicle: { include: { seatTemplates: true } } },
      });
      if (!trip) throw new BookingRequestError("Trip not found", 404);

      const templateSeatNumbers = new Map((trip.vehicle?.seatTemplates || []).map((seat) => [seat.id, seat.seatNumber]));
      const seatNumbers = parsed.data.seatTemplateIds.map((id) => templateSeatNumbers.get(id)).filter((seat): seat is string => Boolean(seat));
      if (seatNumbers.length !== parsed.data.seatTemplateIds.length) throw new BookingRequestError("One or more selected seats are invalid", 400);

      const reservations = await tx.seatReservation.findMany({
        where: { scheduleId: trip.id, seatTemplateId: { in: parsed.data.seatTemplateIds } },
        select: { seatTemplateId: true, status: true, lockedUntil: true, lockedByUserId: true },
      });
      const now = new Date();
      if (
        reservations.length !== parsed.data.seatTemplateIds.length ||
        reservations.some((reservation) =>
          reservation.status !== "LOCKED" ||
          reservation.lockedUntil === null ||
          reservation.lockedUntil <= now ||
          reservation.lockedByUserId !== sessionUser.id
        )
      ) {
        throw new BookingRequestError("One or more selected seats are no longer available", 409);
      }

      const seats = await tx.seat.findMany({ where: { tripId: trip.id, seatNumber: { in: seatNumbers } } });
      if (seats.length !== seatNumbers.length) {
        throw new BookingRequestError("One or more selected seats are not configured for this trip", 409);
      }

      const booking = await tx.booking.create({
        data: {
          userId: sessionUser.id,
          tripId: trip.id,
          idempotencyKey,
          passengerInfo: { seatNumbers },
          totalAmount: Number(trip.fare) * seats.length,
          ticketCode: nanoid(12),
        },
      });
      const claimed = await tx.seatReservation.updateMany({
        where: {
          scheduleId: trip.id,
          seatTemplateId: { in: parsed.data.seatTemplateIds },
          status: "LOCKED",
          lockedByUserId: sessionUser.id,
          lockedUntil: { gt: now },
        },
        data: { status: "PAYMENT_PENDING", bookingId: booking.id },
      });
      if (claimed.count !== seats.length) {
        throw new BookingRequestError("One or more selected seats are no longer available", 409);
      }
      await tx.bookingAuditLog.create({ data: { bookingId: booking.id, userId: sessionUser.id, action: "BOOKING_CREATED", metadata: { tripId: trip.id, seatNumbers } } });

      return { booking, bus: trip.bus, route: trip.route, departureTime: trip.departureTime, seatNumbers };
    }, { isolationLevel: "Serializable" });
    await invalidateSeatCache(parsed.data.tripId);

    const response = CreateBookingResponseSchema.parse({
      bookingId: result.booking.id,
      ticketCode: result.booking.ticketCode,
      status: result.booking.status,
      total: Number(result.booking.totalAmount),
      seats: result.booking.passengerInfo,
      ownerName: result.bus.operator,
      ownerPhone: result.bus.ownerPhone,
      message: "Your seats are held. Continue to payment before the timer expires.",
    });

    const nextResponse = NextResponse.json(response, { status: 201 });
    Object.entries(rateResult.headers).forEach(([key, value]) => nextResponse.headers.set(key, value));
    nextResponse.headers.set("Cache-Control", "no-store");

    return nextResponse;
  } catch (error) {
    if (error instanceof BookingRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if ((error as { code?: string })?.code === "P2002") {
      const existing = await prisma.booking.findFirst({ where: { userId: sessionUser.id, idempotencyKey } });
      if (existing) return NextResponse.json({ bookingId: existing.id, ticketCode: existing.ticketCode, status: existing.status, total: Number(existing.totalAmount), seats: existing.passengerInfo, ownerName: "", ownerPhone: null, message: "Booking already created. Continue to payment." }, { status: 200, headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ error: "Those seats were claimed by another booking. Refresh seat availability." }, { status: 409 });
    }
    console.error("Unable to create booking", error);
    return NextResponse.json({ error: "Unable to create booking" }, { status: 500 });
  }
}
