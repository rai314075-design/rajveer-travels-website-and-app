import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchIpLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getSeatAvailabilityByNumber } from "@/lib/isSeatAvailable";
import { logRedactedError } from "@rajveer/shared";
import { calculateLowestSeatFare, calculateMinPrice } from "@/lib/calculateFare";
import { getCustomSession } from "@/lib/session";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { createPerfTiming } from "@/lib/perfTiming";

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, callback: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await callback(items[index]);
    }
  }));
  return results;
}

export const dynamic = "force-dynamic";

/**
 * GET /api/trips/search?source=&destination=&date=YYYY-MM-DD
 *
 * JSON version of the signed-in search page's query for the mobile app.
 */
export async function GET(req: NextRequest) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to search buses." }, { status: 401 });
  const ipRate = await searchIpLimiter.limit();
  if (!ipRate.success) return RateLimiter.createRateLimitResponse(ipRate);
  const { searchParams } = new URL(req.url);
  const source = searchParams.get("source")?.trim();
  const destination = searchParams.get("destination")?.trim();
  const date = searchParams.get("date")?.trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  const perf = createPerfTiming("/api/trips/search");

  try {
    // Use global Prisma pool for connection reuse in serverless
    const client = prisma;

    // Include seats so we can distinguish sold-out trips from tickets remaining.
    const trips = await perf.db("trip.findMany", () => client.trip.findMany({
      take: 100,
      where: {
        ...(date && {
          travelDate: {
            gte: new Date(`${date}T00:00:00+05:30`),
            lte: new Date(`${date}T23:59:59.999+05:30`),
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
        bus: { isActive: true, deletedAt: null },
        isActive: true,
        deletedAt: null,
        departureTime: { gt: new Date() },
      },
      include: {
        bus: {
          select: {
            operator: true,
            busNumber: true,
            type: true,
            description: true,
            images: true,
            imageMetadata: true,
            minimumFare: true,
            pricePerKm: true,
            seaterAddOn: true,
            sleeperAddOn: true,
            routePoints: { orderBy: { order: "asc" }, select: { id: true, name: true, city: true, address: true, time: true, distanceFromStartKm: true, fare: true, order: true, type: true } },
          },
        },
        route: true,
        vehicle: { include: { seatTemplates: true } },
        seats: { select: { status: true, seatNumber: true } },
      },
      orderBy: { departureTime: "asc" },
    }));

    const result = (await mapWithConcurrency(trips, 2, async (trip) => {
      const fromPoint = source ? trip.bus.routePoints.find((p) => p.type === "PICKUP" && p.city.toLocaleLowerCase() === source.toLocaleLowerCase()) : null;
      const toPoint = destination ? trip.bus.routePoints.find((p) => p.type === "DROP" && p.city.toLocaleLowerCase() === destination.toLocaleLowerCase()) : null;
      const fromKm = fromPoint ? Number(fromPoint.distanceFromStartKm) : 0;
      const toKm = toPoint ? Number(toPoint.distanceFromStartKm) : Math.max(1, ...trip.bus.routePoints.map((point) => Number(point.distanceFromStartKm)));
      if (fromPoint && toPoint && toKm <= fromKm) return null;
      const seatNumbers = [...new Set(trip.seats.map((seat) => seat.seatNumber))];
      const shownFare = fromPoint && toPoint
        ? calculateLowestSeatFare(trip, fromPoint.id, toPoint.id)
        : await calculateMinPrice(trip);
      const availability = toKm > fromKm ? await getSeatAvailabilityByNumber(trip.id, seatNumbers, fromKm, toKm, undefined, perf.db) : new Map<string, boolean>();
      const availableSeats = [...availability.values()].filter(Boolean).length;
      let availableFromSuggestion: string | null = null;
      if (availableSeats === 0 && destination) {
        for (const point of trip.bus.routePoints.filter((item) => item.type === 'PICKUP' && Number(item.distanceFromStartKm) > fromKm && Number(item.distanceFromStartKm) < toKm)) {
          const suggestions = await getSeatAvailabilityByNumber(trip.id, seatNumbers, Number(point.distanceFromStartKm), toKm, undefined, perf.db);
          const count = [...suggestions.values()].filter(Boolean).length;
          if (count > 0) { availableFromSuggestion = point.city; break; }
        }
      }
      return {
        id: trip.id,
        departureTime: trip.departureTime,
        arrivalTime: trip.arrivalTime,
        travelDate: trip.travelDate,
        fare: shownFare,
        baseFare: shownFare,
        minPrice: shownFare,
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
          imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata),
        },
        route: {
          source: trip.route.source,
          destination: trip.route.destination,
          pickupPoint: trip.route.pickupPoint,
          dropPoint: trip.route.dropPoint,
        },
      };
    })).filter((trip): trip is NonNullable<typeof trip> => trip !== null);
    const response = NextResponse.json({ trips: result }, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Cache-Tag': 'trip-search'
      }
    });
    Object.entries(ipRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    perf.finish();
    return response;
  } catch (error) {
    perf.finish();
    logRedactedError("Failed to load trips search data", error);
    return NextResponse.json({ error: "Unable to load trips search data" }, { status: 500 });
  }
}
