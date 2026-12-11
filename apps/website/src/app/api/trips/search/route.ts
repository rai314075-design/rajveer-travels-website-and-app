import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchIpLimiter, searchLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getCustomSession } from "@/lib/session";

// ISR Configuration - revalidate every 60 seconds for trip searches
export const revalidate = 60;

/**
 * GET /api/trips/search?source=&destination=&date=YYYY-MM-DD
 *
 * JSON version of the /search page's query (same filters), for the mobile app.
 * Public, like the search page. Owner phone numbers are intentionally not included.
 */
export async function GET(req: NextRequest) {
  const ipRate = await searchIpLimiter.limit();
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  const session = await getCustomSession();
  const userRate = session ? await searchLimiter.limit(session.id) : null;
  if (userRate && !userRate.success) return RateLimiter.createRateLimitResponse(userRate);
  const { searchParams } = new URL(req.url);
  const source = searchParams.get("source")?.trim();
  const destination = searchParams.get("destination")?.trim();
  const date = searchParams.get("date")?.trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }

  try {
    // Use global Prisma pool for connection reuse in serverless
    const client = prisma;

    // Include seats so we can distinguish sold-out trips from tickets remaining.
    const trips = await client.trip.findMany({
      where: {
        ...(date && {
          travelDate: {
            gte: new Date(`${date}T00:00:00`),
            lte: new Date(`${date}T23:59:59`),
          },
        }),
        route: {
          isActive: true,
          ...(source && { source: { equals: source, mode: "insensitive" } }),
          ...(destination && { destination: { equals: destination, mode: "insensitive" } }),
        },
        bus: { isActive: true, isSoldOut: false },
        isActive: true,
        departureTime: { gt: new Date() },
        seats: { some: { status: "AVAILABLE" } },
      },
      include: {
        bus: true,
        route: true,
        vehicle: { include: { seatTemplates: true } },
        seats: { select: { status: true } },
      },
      orderBy: { departureTime: "asc" },
    });

    const response = NextResponse.json({
      trips: trips.map((trip) => ({
        id: trip.id,
        departureTime: trip.departureTime,
        arrivalTime: trip.arrivalTime,
        travelDate: trip.travelDate,
        fare: Number(trip.fare),
        baseFare: Number(trip.fare),
        totalSeats: trip.seats.length,
        availableSeats: trip.seats.filter((seat) => seat.status === "AVAILABLE").length,
        remainingSeats: trip.seats.filter((seat) => seat.status === "AVAILABLE").length,
        soldOut: Boolean(trip.bus.isSoldOut) || !trip.seats.some((seat) => seat.status === "AVAILABLE"),
        bus: {
          operator: trip.bus.operator,
          busNumber: trip.bus.busNumber,
          type: trip.bus.type,
          description: trip.bus.description,
          upiId: trip.bus.upiId,
          paymentQrUrl: trip.bus.paymentQrUrl,
        },
        route: {
          source: trip.route.source,
          destination: trip.route.destination,
          pickupPoint: trip.route.pickupPoint,
          dropPoint: trip.route.dropPoint,
        },
      })),
    }, {
      headers: {
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
        'X-Cache-Tag': 'trip-search'
      }
    });
    Object.entries(ipRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    if (userRate) Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    console.error("Failed to load trips search data", error);
    return NextResponse.json({ error: "Unable to load trips search data" }, { status: 500 });
  }
}
