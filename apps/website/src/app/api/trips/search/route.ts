import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchIpLimiter, searchLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getCustomSession } from "@/lib/session";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { logRedactedError } from "@rajveer/shared";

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
        },
        ...(source ? { OR: [
          { route: { source: { equals: source, mode: "insensitive" } } },
          { bus: { routePoints: { some: { type: "PICKUP", city: { equals: source, mode: "insensitive" } } } } },
        ] } : {}),
        ...(destination ? { AND: [{ OR: [
          { route: { destination: { equals: destination, mode: "insensitive" } } },
          { bus: { routePoints: { some: { type: "DROP", city: { equals: destination, mode: "insensitive" } } } } },
        ] }] } : {}),
        bus: { isActive: true },
        isActive: true,
        departureTime: { gt: new Date() },
      },
      include: {
        bus: {
          select: {
            operator: true,
            busNumber: true,
            type: true,
            description: true,
            minimumFare: true,
            pricePerKm: true,
            seaterAddOn: true,
            sleeperAddOn: true,
            routePoints: { orderBy: { order: "asc" }, select: { city: true, distanceFromStartKm: true, order: true, type: true } },
          },
        },
        route: true,
        vehicle: { include: { seatTemplates: true } },
        seats: { select: { status: true, seatNumber: true } },
      },
      orderBy: { departureTime: "asc" },
    });

    const result = await Promise.all(trips.map(async (trip) => {
      const fromPoint = source ? trip.bus.routePoints.find((p) => p.city.toLocaleLowerCase() === source.toLocaleLowerCase()) : null;
      const toPoint = destination ? trip.bus.routePoints.find((p) => p.city.toLocaleLowerCase() === destination.toLocaleLowerCase()) : null;
      const fromKm = fromPoint ? Number(fromPoint.distanceFromStartKm) : 0;
      const toKm = toPoint ? Number(toPoint.distanceFromStartKm) : Math.max(1, ...trip.bus.routePoints.map((point) => Number(point.distanceFromStartKm)));
      const seatNumbers = [...new Set(trip.seats.map((seat) => seat.seatNumber))];
      const availableSeats = toKm > fromKm ? (await Promise.all(seatNumbers.map((seatNumber) => isSeatAvailable(trip.id, seatNumber, fromKm, toKm)))).filter(Boolean).length : 0;
      let availableFromSuggestion: string | null = null;
      if (availableSeats === 0 && destination) {
        for (const point of trip.bus.routePoints.filter((item) => item.type === 'PICKUP' && Number(item.distanceFromStartKm) > fromKm && Number(item.distanceFromStartKm) < toKm)) {
          const count = (await Promise.all(seatNumbers.map((seatNumber) => isSeatAvailable(trip.id, seatNumber, Number(point.distanceFromStartKm), toKm)))).filter(Boolean).length;
          if (count > 0) { availableFromSuggestion = point.city; break; }
        }
      }
      return {
        id: trip.id,
        departureTime: trip.departureTime,
        arrivalTime: trip.arrivalTime,
        travelDate: trip.travelDate,
        fare: Number(trip.fare),
        baseFare: trip.bus.routePoints.length ? Math.max(0, toKm - fromKm) * Number(trip.pricePerKm ?? trip.bus.pricePerKm ?? 0) + Math.min(Number(trip.bus.seaterAddOn ?? 0), Number(trip.bus.sleeperAddOn ?? 0)) : Number(trip.minPrice ?? trip.bus.minimumFare ?? trip.fare),
        minPrice: trip.bus.routePoints.length ? Math.max(0, toKm - fromKm) * Number(trip.pricePerKm ?? trip.bus.pricePerKm ?? 0) + Math.min(Number(trip.bus.seaterAddOn ?? 0), Number(trip.bus.sleeperAddOn ?? 0)) : Number(trip.minPrice ?? trip.bus.minimumFare ?? trip.fare),
        searchedFrom: fromPoint?.city ?? trip.route.source,
        searchedTo: toPoint?.city ?? trip.route.destination,
        totalSeats: trip.seats.length,
        availableSeats,
        remainingSeats: availableSeats,
        soldOut: availableSeats === 0,
        availableFromSuggestion,
        bus: {
          operator: trip.bus.operator,
          busNumber: trip.bus.busNumber,
          type: trip.bus.type,
          description: trip.bus.description,
        },
        route: {
          source: trip.route.source,
          destination: trip.route.destination,
          pickupPoint: trip.route.pickupPoint,
          dropPoint: trip.route.dropPoint,
        },
      };
    }));
    const response = NextResponse.json({ trips: result }, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Cache-Tag': 'trip-search'
      }
    });
    Object.entries(ipRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    if (userRate) Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    logRedactedError("Failed to load trips search data", error);
    return NextResponse.json({ error: "Unable to load trips search data" }, { status: 500 });
  }
}
