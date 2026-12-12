import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { BookingListSchema, CreateBookingResponseSchema, CreateBookingSchema, toJsonRow } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { getRedis, getSeatLocks, invalidateSeatCache } from "@/lib/redis";
import { bookingCreateLimiter, paymentLimiter, paymentUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { BookingStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { createBookingPaymentOrder, BookingPaymentOrderError } from "@/lib/createBookingPaymentOrder";
import { isRazorpayConfigured } from "@/lib/razorpay";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { expireBookingHold } from "@/lib/bookingPayment";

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
    const expiredBookings = await client.booking.findMany({
      where: { userId: sessionUser.id, status: "PENDING", paymentStatus: "UNPAID", holdExpiresAt: { lte: new Date() } },
      select: { id: true },
      take: 100,
    });
    await Promise.all(expiredBookings.map((booking) => expireBookingHold(booking.id)));
    const rows = await client.booking.findMany({
      where: {
        userId: sessionUser.id,
        ...(validStatus ? { status: { in: [validStatus] } } : {}),
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        bookingCode: true,
        holdExpiresAt: true,
        payment: { select: { status: true } },
        refundRequest: { select: { status: true } },
        totalAmount: true,
        createdAt: true,
        passengerInfo: true,
        trip: {
          select: {
            departureTime: true,
            arrivalTime: true,
            bus: { select: { busNumber: true, ownerPhone: true } },
            route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
          },
        },
      },
    });
    const jsonRows = toJsonRow(rows).map((booking) => {
      const { bookingCode, ...safeBooking } = booking;
      return booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status) && bookingCode
        ? { ...safeBooking, bookingCode }
        : safeBooking;
    });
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
export async function POST(req: NextRequest) {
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
  if (!isRazorpayConfigured()) {
    return NextResponse.json({ error: "Online payments are temporarily unavailable. Please try again later." }, { status: 503 });
  }

  const idempotencyKey = req.headers.get("Idempotency-Key")?.trim();
  if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "A valid Idempotency-Key header is required." }, { status: 400 });
  }

  try {
    const startPaymentOrder = async (bookingId: string) => {
      const paymentLimit = await paymentLimiter.limit(bookingId);
      if (!paymentLimit.success) throw new BookingRequestError("Too many payment attempts. Try again shortly.", 429);
      const userLimit = await paymentUserHourlyLimiter.limit(sessionUser.id);
      if (!userLimit.success) throw new BookingRequestError("Too many payment attempts. Try again later.", 429);
      return createBookingPaymentOrder({
        bookingId,
        userId: sessionUser.id,
        idempotencyKey,
        origin: getRequestOrigin(req),
      });
    };

    const client = prisma;
    const prior = await client.booking.findFirst({
      where: { userId: sessionUser.id, idempotencyKey },
      select: { id: true, status: true, holdExpiresAt: true, totalAmount: true },
    });
    if (prior) {
      const paymentOrder = await startPaymentOrder(prior.id);
      const response = CreateBookingResponseSchema.parse({
        bookingId: prior.id,
        status: "PENDING",
        holdExpiresAt: prior.holdExpiresAt?.toISOString(),
        total: Number(prior.totalAmount),
        paymentOrder,
      });
      return NextResponse.json(response, { status: 200, headers: { "Cache-Control": "no-store" } });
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

      if (new Set(parsed.data.seatTemplateIds).size !== parsed.data.seatTemplateIds.length) {
        throw new BookingRequestError("Seat selections must be unique", 400);
      }
      const selectedTemplates = new Map((trip.vehicle?.seatTemplates || []).map((seat) => [seat.id, seat]));
      const selectedSeats = parsed.data.seatTemplateIds.map((id) => selectedTemplates.get(id));
      const seatNumbers = selectedSeats.map((seat) => seat?.seatNumber).filter((seat): seat is string => Boolean(seat));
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
      if (seats.some((seat) => seat.status !== "AVAILABLE")) {
        throw new BookingRequestError("One or more selected seats are no longer available", 409);
      }

      const baseFarePerSeat = new Prisma.Decimal(trip.fare);
      const priceLines = selectedSeats.map((seat) => {
        if (!seat) throw new BookingRequestError("One or more selected seats are invalid", 400);
        const addOn = new Prisma.Decimal(seat.addOn);
        return {
          seatTemplateId: seat.id,
          seatNumber: seat.seatNumber,
          seatType: seat.type,
          baseFare: baseFarePerSeat,
          addOn,
          total: baseFarePerSeat.add(addOn),
        };
      });
      const totalBaseFare = baseFarePerSeat.mul(priceLines.length);
      const totalAddOn = priceLines.reduce((sum, line) => sum.add(line.addOn), new Prisma.Decimal(0));
      const totalAmount = priceLines.reduce((sum, line) => sum.add(line.total), new Prisma.Decimal(0));
      const holdExpiresAt = new Date(now.getTime() + 10 * 60 * 1000);

      const booking = await tx.booking.create({
        data: {
          userId: sessionUser.id,
          tripId: trip.id,
          idempotencyKey,
          passengerInfo: {
            seatNumbers,
            pricing: priceLines.map((line) => ({
              seatNumber: line.seatNumber,
              seatType: line.seatType,
              baseFare: Number(line.baseFare),
              addOn: Number(line.addOn),
              total: Number(line.total),
            })),
          },
          baseFare: totalBaseFare,
          addOn: totalAddOn,
          totalAmount,
          status: "PENDING",
          paymentStatus: "UNPAID",
          holdExpiresAt,
        },
      });
      await tx.bookingSeat.createMany({
        data: priceLines.map((line) => ({
          bookingId: booking.id,
          seatTemplateId: line.seatTemplateId,
          seatNumber: line.seatNumber,
          seatType: line.seatType,
          baseFare: line.baseFare,
          addOn: line.addOn,
          total: line.total,
        })),
      });
      const claimed = await tx.seatReservation.updateMany({
        where: {
          scheduleId: trip.id,
          seatTemplateId: { in: parsed.data.seatTemplateIds },
          status: "LOCKED",
          lockedByUserId: sessionUser.id,
          lockedUntil: { gt: now },
        },
        data: { status: "PAYMENT_PENDING", bookingId: booking.id, lockedUntil: holdExpiresAt },
      });
      if (claimed.count !== seats.length) {
        throw new BookingRequestError("One or more selected seats are no longer available", 409);
      }
      await tx.bookingAuditLog.create({ data: { bookingId: booking.id, userId: sessionUser.id, action: "BOOKING_CREATED", metadata: { tripId: trip.id, seatNumbers } } });

      return {
        booking,
      };
    }, { isolationLevel: "Serializable" });
    await invalidateSeatCache(parsed.data.tripId);

    const paymentOrder = await startPaymentOrder(result.booking.id);
    const response = CreateBookingResponseSchema.parse({
      bookingId: result.booking.id,
      status: "PENDING",
      holdExpiresAt: result.booking.holdExpiresAt?.toISOString(),
      total: Number(result.booking.totalAmount),
      paymentOrder,
    });

    const nextResponse = NextResponse.json(response, { status: 201 });
    Object.entries(rateResult.headers).forEach(([key, value]) => nextResponse.headers.set(key, value));
    nextResponse.headers.set("Cache-Control", "no-store");

    return nextResponse;
  } catch (error) {
    if (error instanceof BookingRequestError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof BookingPaymentOrderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if ((error as { code?: string })?.code === "P2002") {
      const existing = await prisma.booking.findFirst({
        where: { userId: sessionUser.id, idempotencyKey },
        select: { id: true, holdExpiresAt: true, totalAmount: true },
      });
      if (existing) {
        try {
          const paymentLimit = await paymentLimiter.limit(existing.id);
          if (!paymentLimit.success) return RateLimiter.createRateLimitResponse(paymentLimit);
          const userLimit = await paymentUserHourlyLimiter.limit(sessionUser.id);
          if (!userLimit.success) return RateLimiter.createRateLimitResponse(userLimit);
          const paymentOrder = await createBookingPaymentOrder({
            bookingId: existing.id,
            userId: sessionUser.id,
            idempotencyKey,
            origin: getRequestOrigin(req),
          });
          return NextResponse.json(CreateBookingResponseSchema.parse({
          bookingId: existing.id,
          status: "PENDING",
          holdExpiresAt: existing.holdExpiresAt?.toISOString(),
          total: Number(existing.totalAmount),
          paymentOrder,
          }), { status: 200, headers: { "Cache-Control": "no-store" } });
        } catch (retryError) {
          if (retryError instanceof BookingPaymentOrderError) {
            return NextResponse.json({ error: retryError.message }, { status: retryError.status });
          }
          console.error("Unable to resume payment order after booking conflict", retryError);
          return NextResponse.json({ error: "Unable to start payment" }, { status: 502 });
        }
      }
      return NextResponse.json({ error: "Those seats were claimed by another booking. Refresh seat availability." }, { status: 409 });
    }
    console.error("Unable to create booking", error);
    return NextResponse.json({ error: "Unable to create booking" }, { status: 500 });
  }
}
