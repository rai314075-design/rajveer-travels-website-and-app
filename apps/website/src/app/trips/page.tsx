import type { Metadata } from "next";
import { getPublicRouteData, routePlaces } from "@/lib/publicRoutes";
import { calculateLowestSeatFare, calculateFullRouteFare } from "@/lib/calculateFare";
import { findStopsJourney } from "@/lib/stopsSearch";
import { placeMatchRank } from "@/lib/placeMatching";
import { formatDateInput } from "@/lib/formatDate";
import { TripBrowser, type BrowseTrip } from "@/components/TripBrowser";
import { titleCasePlace } from "@/lib/titleCase";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Upcoming Bus Trips | Rajveer Travels",
  description: "Browse upcoming bus trips across all routes and find a bus to book.",
};

export default async function TripsPage({ searchParams }: { searchParams?: { source?: string; destination?: string; date?: string } }) {
  const source = searchParams?.source?.trim() ?? "";
  const destination = searchParams?.destination?.trim() ?? "";
  const date = searchParams?.date?.trim() ?? "";
  const routes = await getPublicRouteData();
  const places = routePlaces(routes);
  const trips: BrowseTrip[] = routes.flatMap((route) => route.trips.flatMap((trip) => {
    if (date && formatDateInput(trip.departureTime) !== date) return [];
    const searchTrip = {
      ...trip,
      route: { source: route.source, destination: route.destination, distanceKm: route.distanceKm, stops: route.stops, pickupPoint: route.pickupPoint, dropPoint: route.dropPoint },
    };
    const matchesPlace = (query: string) => route.orderedStops.some((stop) => [stop.name, stop.point, ...trip.bus.routePoints.filter((point) => point.order === stop.order).map((point) => point.name)].some((name) => placeMatchRank(query, name) !== null));
    if (source && !matchesPlace(source)) return [];
    if (destination && !matchesPlace(destination)) return [];
    const journey = source && destination ? findStopsJourney(searchTrip, source, destination) : null;
    if (source && destination && !journey) return [];
    const pickup = journey?.fromPoint ?? [...trip.bus.routePoints].filter((point) => point.type === "PICKUP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm))[0];
    const drop = journey?.toPoint ?? [...trip.bus.routePoints].filter((point) => point.type === "DROP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm)).at(-1);
    let fare = journey?.fare ?? calculateFullRouteFare(searchTrip);
    if (!journey && pickup && drop) {
      try { fare = calculateLowestSeatFare(searchTrip, pickup.id, drop.id); } catch { /* retain the route's calculated full-trip fallback */ }
    }
    return [{
      id: trip.id,
      departureTime: trip.departureTime,
      arrivalTime: trip.arrivalTime,
      fare,
      availableSeats: trip.seats.length,
      from: titleCasePlace(journey?.fromStop.name ?? route.source),
      to: titleCasePlace(journey?.toStop.name ?? route.destination),
      source: journey?.fromStop.name ?? route.source,
      destination: journey?.toStop.name ?? route.destination,
      bus: { operator: trip.bus.operator, type: trip.bus.type, amenities: trip.bus.amenities },
      busNumber: trip.bus.busNumber,
      travelDate: formatDateInput(trip.departureTime),
    } satisfies BrowseTrip];
  })).sort((a, b) => a.departureTime.localeCompare(b.departureTime));

  return <section className="mx-auto max-w-5xl px-3 py-5 text-[#242321] sm:px-6 sm:py-8">
    <header className="mb-5"><h1 className="font-serif text-3xl font-bold">Upcoming Trips</h1><p className="mt-1 text-sm text-[#68645E]">Browse buses on all routes, sorted by earliest departure.</p></header>
    <TripBrowser trips={trips} places={places} source={source} destination={destination} date={date} />
  </section>;
}
