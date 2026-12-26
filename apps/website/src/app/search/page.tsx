import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { getSeatAvailabilityByNumber } from "@/lib/isSeatAvailable";
import { calculateFare, DEFAULT_BASE_FARE } from "@/lib/calculateFare";
import { redirect } from "next/navigation";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { BusSearchResults } from "./BusSearchResults";
import { findStopsJourney, segmentDuration } from "@/lib/stopsSearch";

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

export default async function SearchPage({
  searchParams,
}: {
  searchParams: { source?: string; destination?: string; date?: string; seats?: string; stopsSearch?: string };
}) {
  const { source, destination, date } = searchParams;
  const user = await getCustomSession();
  if (!user) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams)) if (value) query.set(key, value);
    const searchPath = `/search${query.size ? `?${query.toString()}` : ""}`;
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(searchPath)}`);
  }
  const language = user?.language || "ENGLISH";
  const hindi = language === "HINDI";
  const canBook = Boolean(user?.phoneVerified && user?.emailVerified);

  const now = new Date();
  const stopsSearchEnabled = process.env.NEXT_PUBLIC_ENABLE_STOPS_SEARCH === "true" && (searchParams.stopsSearch === undefined || searchParams.stopsSearch === "1");

  const candidateTrips = await prisma.trip.findMany({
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
      ...(!stopsSearchEnabled && source ? { OR: [{ route: { source: { equals: source, mode: "insensitive" } } }, { bus: { routePoints: { some: { type: "PICKUP", city: { equals: source, mode: "insensitive" } } } } }] } : {}),
      ...(!stopsSearchEnabled && destination ? { AND: [{ OR: [{ route: { destination: { equals: destination, mode: "insensitive" } } }, { bus: { routePoints: { some: { type: "DROP", city: { equals: destination, mode: "insensitive" } } } } }] }] } : {}),
      bus: { isActive: true },
      isActive: true,
      departureTime: {
        gt: now,
      },
    },
    select: {
      id: true,
      departureTime: true,
      arrivalTime: true,
      fare: true,
      baseFare: true,
      minPrice: true,
      pricePerKm: true,
      seats: { select: { seatNumber: true } },
      bus: {
        select: {
          operator: true,
          busNumber: true,
          type: true,
          amenities: true,
          minimumFare: true,
          pricePerKm: true,
          seaterAddOn: true,
          sleeperAddOn: true,
          isSoldOut: true,
          description: true,
          images: true,
          imageMetadata: true,
          routePoints: { select: { id: true, name: true, city: true, address: true, time: true, distanceFromStartKm: true, fare: true, order: true, type: true } },
        },
      },
      route: {
        select: {
          source: true,
          destination: true,
          distanceKm: true,
          stops: true,
          pickupPoint: true,
          dropPoint: true,
        },
      },
    },
    orderBy: { departureTime: "asc" },
  });
  const selectedCandidates = stopsSearchEnabled && source && destination
    ? candidateTrips.filter((trip) => findStopsJourney(trip, source, destination))
    : candidateTrips;
  const trips = await mapWithConcurrency(selectedCandidates, 2, async (trip) => {
    const journey = stopsSearchEnabled && source && destination ? findStopsJourney(trip, source, destination) : null;
    const from = journey?.fromPoint ?? (source ? trip.bus.routePoints.find((point) => point.type === "PICKUP" && point.city.toLowerCase() === source.toLowerCase()) : null);
    const to = journey?.toPoint ?? (destination ? trip.bus.routePoints.find((point) => point.type === "DROP" && point.city.toLowerCase() === destination.toLowerCase()) : null);
    const fromKm = from ? Number(from.distanceFromStartKm) : 0;
    const toKm = to ? Number(to.distanceFromStartKm) : Math.max(1, ...trip.bus.routePoints.map((point) => Number(point.distanceFromStartKm)));
    const seatNumbers = [...new Set(trip.seats.map((seat) => seat.seatNumber))];
    const availableForStretch = toKm > fromKm ? await getSeatAvailabilityByNumber(trip.id, seatNumbers, fromKm, toKm) : new Map<string, boolean>();
    const availableSeats = [...availableForStretch.values()].filter(Boolean).length;
    let availableFromSuggestion: string | null = null;
    if (availableSeats === 0 && destination) {
      for (const point of trip.bus.routePoints.filter((point) => point.type === "PICKUP" && Number(point.distanceFromStartKm) > fromKm && Number(point.distanceFromStartKm) < toKm).sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm))) {
        const availableFromPoint = await getSeatAvailabilityByNumber(trip.id, seatNumbers, Number(point.distanceFromStartKm), toKm);
        if ([...availableFromPoint.values()].some(Boolean)) { availableFromSuggestion = point.city; break; }
      }
    }
    const minimumPrice = journey?.fare ?? (from && to
      ? calculateFare(trip, from.id, to.id, 1).farePerSeat
      : Number(trip.fare ?? trip.baseFare ?? DEFAULT_BASE_FARE));
    const fromTime = journey?.fromPoint.time ?? null;
    const toTime = journey?.toPoint.time ?? null;
    const originTime = trip.bus.routePoints.find((point) => point.order === 0)?.time ?? null;
    return { ...trip, segmentFromTime: fromTime, segmentToTime: toTime, segmentDuration: fromTime && toTime ? segmentDuration(fromTime, toTime) : null, originTime, journeyStops: journey?.stops ?? [], routeSource: trip.route.source, routeDestination: trip.route.destination, bus: { ...trip.bus, isSoldOut: availableSeats === 0, imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata) }, fare: minimumPrice, availableSeats, availableFromSuggestion, searchedFrom: from?.city ?? source ?? trip.route.source, searchedTo: to?.city ?? destination ?? trip.route.destination };
  });
  const serializableTrips = trips.map((trip) => ({
    id: trip.id,
    departureTime: trip.departureTime.toISOString(),
    arrivalTime: trip.arrivalTime.toISOString(),
    fare: trip.fare,
    availableSeats: trip.availableSeats,
    availableFromSuggestion: trip.availableFromSuggestion,
    searchedFrom: trip.searchedFrom,
    searchedTo: trip.searchedTo,
    segmentFromTime: trip.segmentFromTime, segmentToTime: trip.segmentToTime, segmentDuration: trip.segmentDuration, originTime: trip.originTime, journeyStops: trip.journeyStops, routeSource: trip.routeSource, routeDestination: trip.routeDestination,
    bus: { operator: trip.bus.operator, busNumber: trip.bus.busNumber, type: trip.bus.type, amenities: trip.bus.amenities, description: trip.bus.description, isSoldOut: trip.bus.isSoldOut, imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata) },
  }));
  const routeSuggestions = stopsSearchEnabled && source && destination && selectedCandidates.length === 0
    ? [...new Map(candidateTrips.flatMap((trip) => {
        const originMatches = trip.route.source.trim().replace(/\s+/g, " ").toLowerCase() === source.trim().replace(/\s+/g, " ").toLowerCase() || trip.bus.routePoints.some((point) => point.city.trim().replace(/\s+/g, " ").toLowerCase() === source.trim().replace(/\s+/g, " ").toLowerCase());
        const destinationMatches = trip.route.destination.trim().replace(/\s+/g, " ").toLowerCase() === destination.trim().replace(/\s+/g, " ").toLowerCase() || trip.bus.routePoints.some((point) => point.city.trim().replace(/\s+/g, " ").toLowerCase() === destination.trim().replace(/\s+/g, " ").toLowerCase());
        if (!originMatches && !destinationMatches) return [];
        const nextSource = originMatches ? source : trip.route.source;
        const nextDestination = originMatches ? trip.route.destination : destination;
        const key = `${nextSource.toLowerCase()}|${nextDestination.toLowerCase()}`;
        return [[key, { source: nextSource, destination: nextDestination } as const]];
      })).values()]
    : [];

  return (
    <section id="results" className="min-h-[calc(100vh-80px)] bg-slate-50">
      <div className="bg-gray-950 text-white">
        <div className="mx-auto max-w-6xl px-4 py-9 sm:px-6 sm:py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-orange-300">Rajveer Travels · Your journey, your way</p>
          <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Book a bus</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-gray-300 sm:text-base">Compare available services, find a comfortable departure, and choose your seat.</p>
            </div>
            {(source || destination || date) && <div className="flex flex-wrap gap-2 text-sm">
              {source && <span className="rounded-full border border-white/15 bg-white/10 px-3 py-2"><span className="mr-2 text-orange-300">From</span>{source}</span>}
              {destination && <span className="rounded-full border border-white/15 bg-white/10 px-3 py-2"><span className="mr-2 text-orange-300">To</span>{destination}</span>}
              {date && <span className="rounded-full border border-white/15 bg-white/10 px-3 py-2"><span className="mr-2 text-orange-300">Date</span>{new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>}
            </div>}
          </div>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-xs text-gray-300 sm:text-sm">
            <span><span className="mr-2 text-orange-300">01</span>Compare buses</span>
            <span><span className="mr-2 text-orange-300">02</span>Choose your seat</span>
            <span><span className="mr-2 text-orange-300">03</span>Confirm your trip</span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {!canBook && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900 shadow-sm">
          {hindi ? "आप बस का समय, मार्ग, जानकारी और किराया देख सकते हैं। बुकिंग के लिए लॉग इन या रजिस्टर करें, Auth0 में ईमेल सत्यापित करें और प्रोफ़ाइल में फोन OTP सत्यापित करें।" : "You can view bus times, routes, details, and prices. To book a bus, log in or register, verify your Gmail in Auth0, and verify your phone with the OTP in your profile."}
        </div>
      )}

      <BusSearchResults trips={serializableTrips} source={source} destination={destination} date={date} seats={searchParams.seats} isLoggedIn={Boolean(user)} canBook={canBook} hindi={hindi} stopsSearchEnabled={stopsSearchEnabled} routeSuggestions={routeSuggestions} />
      </div>
    </section>
  );
}
