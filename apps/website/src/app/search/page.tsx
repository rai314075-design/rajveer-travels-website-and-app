import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { isSeatAvailable } from "@/lib/isSeatAvailable";
import { calculateFare, DEFAULT_BASE_FARE } from "@/lib/calculateFare";
import Link from "next/link";
import { redirect } from "next/navigation";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import { SearchFilters } from "./SearchFilters";
import { findStopsJourney, segmentDuration } from "@/lib/stopsSearch";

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
  const trips = await Promise.all(selectedCandidates.map(async (trip) => {
    const journey = stopsSearchEnabled && source && destination ? findStopsJourney(trip, source, destination) : null;
    const from = journey?.fromPoint ?? (source ? trip.bus.routePoints.find((point) => point.type === "PICKUP" && point.city.toLowerCase() === source.toLowerCase()) : null);
    const to = journey?.toPoint ?? (destination ? trip.bus.routePoints.find((point) => point.type === "DROP" && point.city.toLowerCase() === destination.toLowerCase()) : null);
    const fromKm = from ? Number(from.distanceFromStartKm) : 0;
    const toKm = to ? Number(to.distanceFromStartKm) : Math.max(1, ...trip.bus.routePoints.map((point) => Number(point.distanceFromStartKm)));
    const availableSeats = toKm > fromKm ? (await Promise.all([...new Set(trip.seats.map((seat) => seat.seatNumber))].map((seat) => isSeatAvailable(trip.id, seat, fromKm, toKm)))).filter(Boolean).length : 0;
    let availableFromSuggestion: string | null = null;
    if (availableSeats === 0 && destination) {
      for (const point of trip.bus.routePoints.filter((point) => point.type === "PICKUP" && Number(point.distanceFromStartKm) > fromKm && Number(point.distanceFromStartKm) < toKm).sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm))) {
        const count = (await Promise.all([...new Set(trip.seats.map((seat) => seat.seatNumber))].map((seat) => isSeatAvailable(trip.id, seat, Number(point.distanceFromStartKm), toKm)))).filter(Boolean).length;
        if (count > 0) { availableFromSuggestion = point.city; break; }
      }
    }
    const minimumPrice = journey?.fare ?? (from && to
      ? calculateFare(trip, from.id, to.id, 1).farePerSeat
      : Number(trip.fare ?? trip.baseFare ?? DEFAULT_BASE_FARE));
    const fromTime = journey?.fromPoint.time ?? null;
    const toTime = journey?.toPoint.time ?? null;
    const originTime = trip.bus.routePoints.find((point) => point.order === 0)?.time ?? null;
    return { ...trip, segmentFromTime: fromTime, segmentToTime: toTime, segmentDuration: fromTime && toTime ? segmentDuration(fromTime, toTime) : null, originTime, journeyStops: journey?.stops ?? [], routeSource: trip.route.source, routeDestination: trip.route.destination, bus: { ...trip.bus, isSoldOut: availableSeats === 0, imageGallery: normalizeBusImageGallery(trip.bus.images, trip.bus.imageMetadata) }, fare: minimumPrice, availableSeats, availableFromSuggestion, searchedFrom: from?.city ?? source ?? trip.route.source, searchedTo: to?.city ?? destination ?? trip.route.destination };
  }));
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
    <section id="results" className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Rajveer Travels</p>
        <h1 className="mt-2 text-3xl font-bold text-gray-950">Book a bus</h1>
        <p className="mt-1 text-sm text-gray-500">Compare buses, choose your seat, and travel comfortably.</p>
      </div>

      {!canBook && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {hindi ? "आप बस का समय, मार्ग, जानकारी और किराया देख सकते हैं। बुकिंग के लिए लॉग इन या रजिस्टर करें, Auth0 में ईमेल सत्यापित करें और प्रोफ़ाइल में फोन OTP सत्यापित करें।" : "You can view bus times, routes, details, and prices. To book a bus, log in or register, verify your Gmail in Auth0, and verify your phone with the OTP in your profile."}
        </div>
      )}

      <SearchFilters trips={serializableTrips} emptyContent={stopsSearchEnabled && source && destination ? <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center"><p className="font-semibold text-gray-900">No buses found from {source} to {destination}</p>{routeSuggestions.length > 0 && <div className="mt-4"><p className="text-sm text-gray-600">Try these routes from the same city:</p><div className="mt-2 flex flex-wrap justify-center gap-2">{routeSuggestions.map((route) => <a key={`${route.source}-${route.destination}`} className="rounded-full bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800" href={`/search?${new URLSearchParams({ source: route.source, destination: route.destination, ...(date ? { date } : {}) }).toString()}`}>{route.source} → {route.destination}</a>)}</div></div>}<a href="/search#results" className="mt-5 inline-flex rounded-lg bg-orange-600 px-4 py-2 font-semibold text-white">Browse all buses</a></div> : <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-600">No buses found for this route/date.</div>}>{(visibleTrips) => <>
      <div className="space-y-4">
        {visibleTrips.map((trip) => {
          const detailQuery = new URLSearchParams({ ...(source ? { source } : {}), ...(destination ? { destination } : {}), ...(date ? { date } : {}), ...(searchParams.seats ? { seats: searchParams.seats } : {}) });
          return <Link key={trip.id} href={`/trip/${encodeURIComponent(trip.id)}?${detailQuery.toString()}`} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:border-orange-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600">
            <div className="relative h-28 bg-orange-50 sm:h-36"><BusPhotoFrame url={trip.bus.imageGallery[0]?.url} alt={`${trip.bus.operator} ${trip.bus.busNumber}`} width={800} aspect="video" className="h-full w-full" /><span className="absolute left-3 top-3 rounded-md bg-orange-600 px-2.5 py-1 text-xs font-semibold text-white">{trip.bus.type.replace(/_/g, " ")}</span>{trip.bus.isSoldOut && <span className="absolute right-3 top-3 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Sold out</span>}</div>
            <div className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-gray-950">{trip.bus.operator}</p><span className="text-xs text-gray-500">{trip.bus.busNumber}</span></div><div className="text-right"><p className="text-xs text-gray-500">{source && destination ? "Fare for searched route" : "Starting from"}</p><p className="text-2xl font-semibold text-orange-600">&#8377;{trip.fare.toString()} <span className="text-xs font-normal text-gray-500">per seat</span></p></div></div>
              {stopsSearchEnabled && source && destination ? <><p className="mt-4 font-semibold text-gray-950">{trip.routeSource} &rarr; {trip.routeDestination}</p><p className="mt-1 text-sm text-gray-700">Your journey: {trip.searchedFrom} &rarr; {trip.searchedTo}</p><div className="mt-3 flex flex-wrap items-center gap-2 text-sm">{trip.journeyStops.map((stop, index) => <span key={`${stop.city}-${index}`} className={`rounded-full px-2.5 py-1 ${stop.city.trim().toLowerCase() === trip.searchedFrom.trim().toLowerCase() || stop.city.trim().toLowerCase() === trip.searchedTo.trim().toLowerCase() ? "bg-orange-600 font-semibold text-white" : "bg-gray-100 text-gray-700"}`}>{stop.city}{stop.time ? ` \u00b7 ${stop.time}` : ""}{index < trip.journeyStops.length - 1 ? " \u2192" : ""}</span>)}</div><div className="mt-3 space-y-1 text-sm text-gray-700">{trip.segmentFromTime && trip.segmentToTime ? <><p>Departs {trip.searchedFrom} at {trip.segmentFromTime}</p><p>Reaches {trip.searchedTo} at {trip.segmentToTime}</p>{trip.segmentDuration && <p>Journey duration: {trip.segmentDuration}</p>}</> : <p>Bus departs {trip.routeSource} at {trip.originTime ?? new Date(trip.departureTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p>}</div></> : <><div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-orange-50/60 p-3 sm:gap-4"><div><p className="text-lg font-semibold text-gray-950">{new Date(trip.departureTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p><p className="truncate text-xs text-gray-600">{trip.searchedFrom}</p></div><div className="min-w-12 text-center text-xs text-gray-500">{Math.floor((new Date(trip.arrivalTime).getTime() - new Date(trip.departureTime).getTime()) / 3_600_000)}h {Math.floor(((new Date(trip.arrivalTime).getTime() - new Date(trip.departureTime).getTime()) % 3_600_000) / 60_000)}m<div className="mt-1 border-t border-dashed border-orange-400" /></div><div className="text-right"><p className="text-lg font-semibold text-gray-950">{new Date(trip.arrivalTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p><p className="truncate text-xs text-gray-600">{trip.searchedTo}</p></div></div><p className="mt-3 text-sm text-gray-600">{trip.searchedFrom} &rarr; {trip.searchedTo}</p></>}{trip.bus.description && <p className="mt-2 line-clamp-2 text-sm text-gray-700">{trip.bus.description}</p>}<p className="mt-2 text-sm font-medium text-orange-700">{trip.availableSeats} seats left for this stretch</p>
              {trip.availableFromSuggestion && <span className="mt-2 inline-block text-sm font-semibold text-brand-700">Seats free from {trip.availableFromSuggestion}. Open trip details to see this route.</span>}
              <span className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white group-hover:bg-orange-700">View Bus &amp; Book &rarr;</span>
            </div>
          </Link>;
        })}
      </div></>}</SearchFilters>
    </section>
  );
}
