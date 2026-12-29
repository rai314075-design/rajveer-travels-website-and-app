import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { CreateBookingResponseSchema, CreateBookingSchema, logRedactedError, SEAT_PAYMENT_EXTENSION_MINUTES, toJsonRow } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { invalidateSeatCache } from "@/lib/redis";
import { bookingCreateLimiter, paymentLimiter, paymentUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { BookingStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { createBookingPaymentOrder, BookingPaymentOrderError } from "@/lib/createBookingPaymentOrder";
import { getRazorpayConfigurationError, isRazorpayConfigured } from "@/lib/razorpay";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { expireBookingHold, failPendingBookingPaymentStart } from "@/lib/bookingPayment";
import { calculateFare } from "@/lib/calculateFare";
import { randomBytes } from "crypto";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { formatError } from "@/lib/formatError";
import { createPerfTiming } from "@/lib/perfTiming";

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
  const perf = createPerfTiming("/api/bookings [GET]");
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
    const expiredBookings = await perf.db("booking.findMany expired holds", () => client.booking.findMany({
      where: { userId: sessionUser.id, status: "PENDING", paymentStatus: "UNPAID", holdExpiresAt: { lte: new Date() } },
      select: { id: true },
      take: 100,
    }));
    for (const booking of expiredBookings) await expireBookingHold(booking.id);
    const rows = await perf.db("booking.findMany user history", () => client.booking.findMany({
      where: {
        userId: sessionUser.id,
        hiddenByUserAt: null,
        ...(validStatus ? { status: { in: [validStatus] } } : {}),
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        refundStatus: true,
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
            bus: { select: { busNumber: true, ownerPhone: true, images: true, imageMetadata: true } },
            route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
          },
        },
      },
    }));
    const jsonRows = toJsonRow(rows).map((booking) => {
      const bus = booking.trip.bus;
      const { images, imageMetadata, ...busFields } = bus;
      const withBusPhoto = { ...booking, trip: { ...booking.trip, bus: { ...busFields, imageGallery: normalizeBusImageGallery(images, imageMetadata) } } };
      const { bookingCode, ...safeBooking } = withBusPhoto;
      return booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && ["CONFIRMED", "CANCELLATION_REQUESTED", "BOARDED", "COMPLETED"].includes(booking.status) && bookingCode
        ? { ...safeBooking, bookingCode }
        : safeBooking;
    });
    if (status === "ALL") {
      // Keep the generic wrapper so other consumers aren't surprised by shape changes;
      // the frontend layer unwraps the array itself.
      perf.finish();
      return NextResponse.json({ items: jsonRows }, { headers: { 'Cache-Control': 'private, no-cache, must-revalidate' } });
    }
    perf.finish();
    return NextResponse.json(jsonRows, { headers: { 'Cache-Control': 'private, no-cache, must-revalidate' } });
  } catch (error) {
    perf.finish();
    logRedactedError("Unable to load bookings", error);
    return NextResponse.json({ error: "Unable to load bookings" }, { status: 500 });
  }
}

/**
 * POST /api/bookings - Create a new booking
 * Rate-limited: 20 bookings per minute per IP/user
 * Uses global Prisma transaction pool
 */
export async function POST(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Please log in to book a ticket" }, { status: 401 });
  if (!sessionUser.phoneVerified) return NextResponse.json({ code: "PHONE_NOT_VERIFIED", error: "Please verify your mobile number to book your seat." }, { status: 403 });
  if (!sessionUser.emailVerified) return NextResponse.json({ code: "EMAIL_NOT_VERIFIED", error: "Verify your email before booking a ticket." }, { status: 403 });

  // Apply rate limiting after authentication so signed-out requests consistently receive 401.
  const rateResult = await bookingCreateLimiter.limit(sessionUser.id);
  if (!rateResult.success) {
    return RateLimiter.createRateLimitResponse(rateResult);
  }

  const parsed = CreateBookingSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (!isRazorpayConfigured()) {
    console.error("Razorpay configuration check failed", formatError(new Error(getRazorpayConfigurationError() ?? "Payment configuration is invalid.")));
    return NextResponse.json({ error: "Online payments are temporarily unavailable. Please try again later." }, { status: 503 });
  }

  const idempotencyKey = req.headers.get("Idempotency-Key")?.trim();
  if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "A valid Idempotency-Key header is required." }, { status: 400 });
  }

  let bookingStage = "initialization";
  let bookingIdForCleanup: string | null = null;
  try {
    const startPaymentOrder = async (bookingId: string) => {
      bookingStage = "payment order creation";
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
      if (prior.status !== "PENDING") {
        return NextResponse.json(
          { error: `This booking request was already processed (status: ${prior.status}).`, bookingId: prior.id, status: prior.status },
          { status: 409, headers: { "Cache-Control": "no-store" } },
        );
      }
      bookingIdForCleanup = prior.id;
      const paymentOrder = await startPaymentOrder(prior.id);
      const latestBooking = await client.booking.findUnique({ where: { id: prior.id }, select: { holdExpiresAt: true } });
      const response = CreateBookingResponseSchema.parse({
        bookingId: prior.id,
        status: "PENDING",
        holdExpiresAt: latestBooking?.holdExpiresAt?.toISOString(),
        total: Number(prior.totalAmount),
        paymentOrder,
      });
      return NextResponse.json(response, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    bookingStage = "booking transaction";
    const result = await client.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({
        where: { id: parsed.data.tripId },
        include: { bus: { include: { routePoints: true, specialFares: true } }, route: true, vehicle: { include: { seatTemplates: true } }, journeyState: true },
      });
      if (!trip) throw new BookingRequestError("Trip not found", 404);
      if (trip.departureTime <= new Date() || trip.journeyState?.status === "COMPLETED") throw new BookingRequestError("This trip has ended and is read-only", 409);

      if (new Set(parsed.data.seatTemplateIds).size !== parsed.data.seatTemplateIds.length) {
        throw new BookingRequestError("Seat selections must be unique", 400);
      }
      const selectedTemplates = new Map((trip.vehicle?.seatTemplates || []).map((seat) => [seat.id, seat]));
      const selectedSeats = parsed.data.seatTemplateIds.map((id) => selectedTemplates.get(id));
      const seatNumbers = selectedSeats.map((seat) => seat?.seatNumber).filter((seat): seat is string => Boolean(seat));
      if (seatNumbers.length !== parsed.data.seatTemplateIds.length) throw new BookingRequestError("One or more selected seats are invalid", 400);
      if (parsed.data.passengers) {
        const passengerSeats = parsed.data.passengers.map((passenger) => passenger.seatNumber).sort();
        if (passengerSeats.length !== seatNumbers.length || passengerSeats.join("|") !== [...seatNumbers].sort().join("|")) {
          throw new BookingRequestError("Provide one passenger for each selected seat.", 400);
        }
      }

      const points = trip.bus.routePoints;
      const pickup = points.find((point) => point.id === parsed.data.pickupId && point.type === "PICKUP");
      const drop = points.find((point) => point.id === parsed.data.dropId && point.type === "DROP");
      if (points.length && (!pickup || !drop)) throw new BookingRequestError("Choose a valid pickup and drop point", 400);
      const fromKm = pickup ? Number(pickup.distanceFromStartKm) : 0;
      const toKm = drop ? Number(drop.distanceFromStartKm) : 1_000_000_000;
      if (toKm <= fromKm) throw new BookingRequestError("Drop point must be after pickup point", 400);
      const now = new Date();
      for (const seatNumber of [...seatNumbers].sort((a, b) => a.localeCompare(b))) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${trip.id}), hashtext(${seatNumber}))`;
        if (!(await isSeatAvailable(trip.id, seatNumber, fromKm, toKm, { db: tx, ignoreUserId: sessionUser.id, now }))) {
          throw new BookingRequestError("This seat is not available for this stretch, please choose another seat", 409);
        }
      }

      const reservations = await tx.seatReservation.findMany({
        where: { scheduleId: trip.id, seatTemplateId: { in: parsed.data.seatTemplateIds }, status: "LOCKED", lockedByUserId: sessionUser.id, fromKm, toKm, lockedUntil: { gt: now } },
        select: { seatTemplateId: true, status: true, lockedUntil: true, lockedByUserId: true },
      });
      if (
        reservations.length !== parsed.data.seatTemplateIds.length ||
        reservations.some((reservation) =>
          reservation.status !== "LOCKED" ||
          reservation.lockedUntil === null ||
          reservation.lockedUntil <= now ||
          reservation.lockedByUserId !== sessionUser.id
        )
      ) {
        throw new BookingRequestError("Your seat hold expired. Select the seats again.", 409);
      }

      const seats = await tx.seat.findMany({ where: { tripId: trip.id, seatNumber: { in: seatNumbers } } });
      if (seats.length !== seatNumbers.length) {
        throw new BookingRequestError("One or more selected seats are not configured for this trip", 409);
      }

      let farePerSeat = 799;
      let distanceKm: number | null = null;
      let feeAmount = 0;
      let fareSnapshot: ReturnType<typeof calculateFare> | null = null;
      if (trip.bus.routePoints.length) {
        if (!parsed.data.pickupId || !parsed.data.dropId) throw new BookingRequestError("Choose a pickup and drop point before booking", 400);
        try {
          fareSnapshot = calculateFare(trip, parsed.data.pickupId, parsed.data.dropId, selectedSeats.length, selectedSeats.map((seat) => seat?.type ?? "SEAT"));
          farePerSeat = fareSnapshot.farePerSeat;
          distanceKm = fareSnapshot.distanceKm;
          feeAmount = fareSnapshot.feeAmount;
        } catch (error) {
          throw new BookingRequestError(error instanceof Error ? error.message : "Invalid pickup/drop selection", 400);
        }
      }
      const baseFarePerSeat = new Prisma.Decimal(farePerSeat);
      const priceLines = selectedSeats.map((seat, index) => {
        if (!seat) throw new BookingRequestError("One or more selected seats are invalid", 400);
        const fareLine = fareSnapshot?.priceLines[index];
        const addOn = new Prisma.Decimal(fareLine?.addOn ?? 0);
        const seatBaseFare = new Prisma.Decimal(fareLine?.baseFare ?? farePerSeat);
        return {
          seatTemplateId: seat.id,
          seatNumber: seat.seatNumber,
          seatType: seat.type,
          baseFare: seatBaseFare,
          addOn,
          total: seatBaseFare.add(addOn),
        };
      });
      const totalBaseFare = priceLines.reduce((sum, line) => sum.add(line.baseFare), new Prisma.Decimal(0));
      const totalAddOn = priceLines.reduce((sum, line) => sum.add(line.addOn), new Prisma.Decimal(0));
      const totalAmount = fareSnapshot ? new Prisma.Decimal(fareSnapshot.totalAmount) : priceLines.reduce((sum, line) => sum.add(line.total), new Prisma.Decimal(0));
      const firstSeatExpiry = Math.min(...reservations.map((reservation) => reservation.lockedUntil!.getTime()));
      const holdExpiresAt = new Date(firstSeatExpiry + SEAT_PAYMENT_EXTENSION_MINUTES * 60 * 1000);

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
            ...(parsed.data.passengers ? { passengerDetails: parsed.data.passengers.map((passenger) => ({ ...passenger })) } : {}),
          },
          passengers: (parsed.data.passengers ?? []) as unknown as Prisma.InputJsonValue,
          contactEmail: parsed.data.contactEmail ?? null,
          baseFare: totalBaseFare,
          addOn: totalAddOn,
          totalAmount,
          ...(fareSnapshot ? {
            farePerSeat: baseFarePerSeat,
            distanceKm: new Prisma.Decimal(distanceKm!),
            feeAmount: new Prisma.Decimal(feeAmount),
            pickupSnapshot: { id: fareSnapshot.pickup.id, name: fareSnapshot.pickup.name, city: fareSnapshot.pickup.city, address: fareSnapshot.pickup.address, time: fareSnapshot.pickup.time },
            dropSnapshot: { id: fareSnapshot.drop.id, name: fareSnapshot.drop.name, city: fareSnapshot.drop.city, address: fareSnapshot.drop.address, time: fareSnapshot.drop.time },
          } : {}),
          ticketToken: randomBytes(32).toString("base64url"),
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
          tripId: trip.id,
          fromKm,
          toKm,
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
          fromKm,
          toKm,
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
    bookingStage = "seat cache invalidation";
    bookingIdForCleanup = result.booking.id;
    await invalidateSeatCache(parsed.data.tripId);

    bookingStage = "payment order creation";
    const paymentOrder = await startPaymentOrder(result.booking.id);
    const latestBooking = await client.booking.findUnique({ where: { id: result.booking.id }, select: { holdExpiresAt: true } });
    const response = CreateBookingResponseSchema.parse({
      bookingId: result.booking.id,
      status: "PENDING",
      holdExpiresAt: latestBooking?.holdExpiresAt?.toISOString(),
      total: Number(result.booking.totalAmount),
      paymentOrder,
    });

    const nextResponse = NextResponse.json(response, { status: 201 });
    Object.entries(rateResult.headers).forEach(([key, value]) => nextResponse.headers.set(key, value));
    nextResponse.headers.set("Cache-Control", "no-store");

    return nextResponse;
  } catch (error) {
    if (bookingStage === "payment order creation" && bookingIdForCleanup) {
      if (error instanceof BookingRequestError && error.status === 429) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      console.error(`Unable to create booking (stage: ${bookingStage})`, formatError(error));
      try {
        await failPendingBookingPaymentStart(bookingIdForCleanup, "Payment order creation failed.");
      } catch (cleanupError) {
        console.error("Payment order failure cleanup failed", formatError(cleanupError));
      }
      return NextResponse.json({ error: "Payment could not be started. Please try again." }, { status: 502 });
    }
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
        bookingIdForCleanup = existing.id;
        bookingStage = "payment order creation";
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
          const latestBooking = await prisma.booking.findUnique({ where: { id: existing.id }, select: { holdExpiresAt: true } });
          return NextResponse.json(CreateBookingResponseSchema.parse({
          bookingId: existing.id,
          status: "PENDING",
          holdExpiresAt: latestBooking?.holdExpiresAt?.toISOString(),
          total: Number(existing.totalAmount),
          paymentOrder,
          }), { status: 200, headers: { "Cache-Control": "no-store" } });
        } catch (retryError) {
          if (retryError instanceof BookingRequestError && retryError.status === 429) {
            return NextResponse.json({ error: retryError.message }, { status: retryError.status });
          }
          console.error("Unable to resume payment order after booking conflict", formatError(retryError));
          try {
            await failPendingBookingPaymentStart(existing.id, "Payment order creation failed.");
          } catch (cleanupError) {
            console.error("Payment order failure cleanup failed", formatError(cleanupError));
          }
          return NextResponse.json({ error: "Payment could not be started. Please try again." }, { status: 502 });
        }
      }
      return NextResponse.json({ error: "Those seats were claimed by another booking. Refresh seat availability." }, { status: 409 });
    }
    console.error(`Unable to create booking (stage: ${bookingStage})`, formatError(error));
    return NextResponse.json({ error: "Unable to create booking" }, { status: 500 });
  }
}
