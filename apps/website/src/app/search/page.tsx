import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { getSeatAvailabilityByNumber } from "@/lib/isSeatAvailable";
import { calculateLowestSeatFare, calculateMinPrice } from "@/lib/calculateFare";
import { redirect } from "next/navigation";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { BusSearchResults } from "./BusSearchResults";
import { findStopsJourney, normalizeCity, segmentDuration } from "@/lib/stopsSearch";
import { closePlaceSuggestions, findPlaceJourney, matchJourneySide, type PlaceKind } from "@/lib/placeSearchV2";
import PlaceAutocomplete from "@/components/PlaceAutocomplete";
import { createPerfTiming } from "@/lib/perfTiming";
import { formatDate } from "@/lib/formatDate";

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
  searchParams: { source?: string; destination?: string; fromType?: string; toType?: string; date?: string; seats?: string; stopsSearch?: string };
}) {
  const { source, destination, date } = searchParams;
  const fromType: PlaceKind | undefined = searchParams.fromType === "city" || searchParams.fromType === "point" ? searchParams.fromType : undefined;
  const toType: PlaceKind | undefined = searchParams.toType === "city" || searchParams.toType === "point" ? searchParams.toType : undefined;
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
  const perf = createPerfTiming("/search");
  const stopsSearchEnabled = process.env.NEXT_PUBLIC_ENABLE_STOPS_SEARCH === "true" && (searchParams.stopsSearch === undefined || searchParams.stopsSearch === "1");

  const candidateTrips = await perf.db("trip.findMany", () => prisma.trip.findMany({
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
      ...(!stopsSearchEnabled && source ? { OR: [{ route: { source: { equals: source, mode: "insensitive" } } }, { bus: { routePoints: { some: { type: "PICKUP", city: { equals: source, mode: "insensitive" } } } } }] } : {}),
      ...(!stopsSearchEnabled && destination ? { AND: [{ OR: [{ route: { destination: { equals: destination, mode: "insensitive" } } }, { bus: { routePoints: { some: { type: "DROP", city: { equals: destination, mode: "insensitive" } } } } }] }] } : {}),
      bus: { isActive: true, deletedAt: null },
      isActive: true,
      deletedAt: null,
      departureTime: {
        gt: now,
      },
    },
    select: {
      id: true,
      routeId: true,
      departureTime: true,
      arrivalTime: true,
      fare: true,
      baseFare: true,
      minPrice: true,
      pricePerKm: true,
      seats: { select: { seatNumber: true } },
      bus: {
        select: {
          routeId: true,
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
          id: true,
          source: true,
          destination: true,
          distanceKm: true,
          stops: true,
          pickupPoint: true,
          dropPoint: true,
        },
      },
      vehicle: { select: { seatTemplates: { select: { type: true } } } },
    },
    orderBy: { departureTime: "asc" },
  }));
  const selectedCandidates = stopsSearchEnabled && source && destination
    ? candidateTrips.filter((trip) => fromType || toType ? findPlaceJourney(trip, source, destination, fromType, toType) : findStopsJourney(trip, source, destination))
    : candidateTrips;
  const trips = await mapWithConcurrency(selectedCandidates, 2, async (trip) => {
    const journey = stopsSearchEnabled && source && destination
      ? fromType || toType ? findPlaceJourney(trip, source, destination, fromType, toType) : findStopsJourney(trip, source, destination)
      : null;
    const from = journey?.fromPoint ?? (source ? trip.bus.routePoints.find((point) => point.type === "PICKUP" && point.city.toLowerCase() === source.toLowerCase()) : null);
    const to = journey?.toPoint ?? (destination ? trip.bus.routePoints.find((point) => point.type === "DROP" && point.city.toLowerCase() === destination.toLowerCase()) : null);
    const fromKm = from ? Number(from.distanceFromStartKm) : 0;
    const toKm = to ? Number(to.distanceFromStartKm) : Math.max(1, ...trip.bus.routePoints.map((point) => Number(point.distanceFromStartKm)));
    const seatNumbers = [...new Set(trip.seats.map((seat) => seat.seatNumber))];
    const availableForStretch = toKm > fromKm ? await getSeatAvailabilityByNumber(trip.id, seatNumbers, fromKm, toKm, undefined, perf.db) : new Map<string, boolean>();
    const availableSeats = [...availableForStretch.values()].filter(Boolean).length;
    let availableFromSuggestion: string | null = null;
    if (availableSeats === 0 && destination) {
      for (const point of trip.bus.routePoints.filter((point) => point.type === "PICKUP" && Number(point.distanceFromStartKm) > fromKm && Number(point.distanceFromStartKm) < toKm).sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm))) {
        const availableFromPoint = await getSeatAvailabilityByNumber(trip.id, seatNumbers, Number(point.distanceFromStartKm), toKm, undefined, perf.db);
        if ([...availableFromPoint.values()].some(Boolean)) { availableFromSuggestion = point.city; break; }
      }
    }
    const minimumPrice = journey?.fare ?? (from && to
      ? calculateLowestSeatFare(trip, from.id, to.id)
      : await calculateMinPrice(trip));
    const fromTime = journey?.fromPoint.time ?? null;
    const toTime = journey?.toPoint.time ?? null;
    const originTime = trip.bus.routePoints.find((point) => point.order === 0)?.time ?? null;
    const typedJourney = journey && "fromIsPoint" in journey ? journey : null;
    const searchedFromPoint = typedJourney?.fromIsPoint ? typedJourney.fromPoint.name : !fromType && from && source && normalizeCity(source) !== normalizeCity(from.city) ? from.name : null;
    const searchedToPoint = typedJourney?.toIsPoint ? typedJourney.toPoint.name : !toType && to && destination && normalizeCity(destination) !== normalizeCity(to.city) ? to.name : null;
    return { ...trip, segmentFromTime: fromTime, segmentToTime: toTime, segmentDuration: fromTime && toTime ? segmentDuration(fromTime, toTime) : null, originTime, journeyStops: journey?.stops ?? [], routeSource: trip.route.source, routeDestination: trip.route.destination, bus: { ...trip.bus, isSoldOut: availableSeats === 0, imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata) }, fare: minimumPrice, availableSeats, availableFromSuggestion, searchedFrom: from?.city ?? source ?? trip.route.source, searchedTo: to?.city ?? destination ?? trip.route.destination, searchedFromPoint, searchedToPoint };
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
    searchedFromPoint: trip.searchedFromPoint,
    searchedToPoint: trip.searchedToPoint,
    segmentFromTime: trip.segmentFromTime, segmentToTime: trip.segmentToTime, segmentDuration: trip.segmentDuration, originTime: trip.originTime, journeyStops: trip.journeyStops, routeSource: trip.routeSource, routeDestination: trip.routeDestination,
    bus: { operator: trip.bus.operator, busNumber: trip.bus.busNumber, type: trip.bus.type, amenities: trip.bus.amenities, description: trip.bus.description, isSoldOut: trip.bus.isSoldOut, imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata) },
  }));
  const routeSuggestions = stopsSearchEnabled && source && destination && selectedCandidates.length === 0
    ? [...new Map(candidateTrips.flatMap((trip) => {
        const fromMatches = Boolean(matchJourneySide(trip, source, fromType, "from"));
        const toMatches = Boolean(matchJourneySide(trip, destination, toType, "to"));
        if (!fromMatches && !toMatches) return [];
        const key = `${normalizeCity(trip.route.source)}|${normalizeCity(trip.route.destination)}`;
        return [[key, { source: trip.route.source, destination: trip.route.destination } as const]];
      })).values()]
    : [];
  const didYouMeanFrom = stopsSearchEnabled && source && selectedCandidates.length === 0 ? closePlaceSuggestions(candidateTrips, source, fromType, "from") : [];
  const didYouMeanTo = stopsSearchEnabled && destination && selectedCandidates.length === 0 ? closePlaceSuggestions(candidateTrips, destination, toType, "to") : [];

  perf.finish();
  return (
    <section id="results" className="mx-auto min-h-[calc(100vh-80px)] max-w-5xl bg-gray-50 px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-gray-950 sm:text-3xl">Book a bus</h1>
        <p className="mt-1 text-sm text-gray-600">Compare buses, choose your seat, and travel comfortably.</p>
        {(source || destination || date) && <p className="mt-3 text-sm font-medium text-gray-700">
          {[source, destination].filter(Boolean).join(" → ")}{source && destination && date ? " · " : ""}{date ? formatDate(`${date}T00:00:00+05:30`) : ""}
        </p>}
      </header>

      <form action="/search" method="GET" className="mb-6 grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
        {stopsSearchEnabled && <input type="hidden" name="stopsSearch" value="1" />}
        <label className="text-xs font-semibold text-gray-600">From<PlaceAutocomplete name="source" typeName="fromType" label="From" defaultValue={source} defaultType={fromType} placeholder="City or pickup point" required className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm text-gray-900" /></label>
        <label className="text-xs font-semibold text-gray-600">To<PlaceAutocomplete name="destination" typeName="toType" label="To" defaultValue={destination} defaultType={toType} placeholder="City or drop point" required className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm text-gray-900" /></label>
        <label className="text-xs font-semibold text-gray-600">Date<input name="date" type="date" defaultValue={date} className="mt-1 min-h-11 w-full rounded-lg border px-3 text-sm text-gray-900" /></label>
        <button className="min-h-11 rounded-lg bg-orange-600 px-5 font-semibold text-white">Search</button>
      </form>

      {!canBook && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {hindi ? "आप बस का समय, मार्ग, जानकारी और किराया देख सकते हैं। बुकिंग के लिए लॉग इन या रजिस्टर करें, Auth0 में ईमेल सत्यापित करें और प्रोफ़ाइल में फोन OTP सत्यापित करें।" : "You can view bus times, routes, details, and prices. To book a bus, log in or register, verify your Gmail in Auth0, and verify your phone with the OTP in your profile."}
        </div>
      )}

      <BusSearchResults trips={serializableTrips} source={source} destination={destination} fromType={fromType} toType={toType} date={date} seats={searchParams.seats} isLoggedIn={Boolean(user)} canBook={canBook} hindi={hindi} stopsSearchEnabled={stopsSearchEnabled} routeSuggestions={routeSuggestions} didYouMeanFrom={didYouMeanFrom} didYouMeanTo={didYouMeanTo} />
    </section>
  );
}
