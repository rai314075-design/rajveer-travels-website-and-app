"use client";

import Link from "next/link";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import { SearchFilters, type FilterTrip } from "./SearchFilters";
import { titleCasePlace } from "@/lib/titleCase";

type StopSummary = { city: string; time: string | null };
type TripResult = FilterTrip & {
  arrivalTime: string;
  availableFromSuggestion: string | null;
  searchedFrom: string;
  searchedTo: string;
  searchedFromPoint: string | null;
  searchedToPoint: string | null;
  segmentFromTime: string | null;
  segmentToTime: string | null;
  segmentDuration: string | null;
  originTime: string | null;
  journeyStops: StopSummary[];
  routeSource: string;
  routeDestination: string;
  bus: FilterTrip["bus"] & { busNumber: string; description: string | null; isSoldOut: boolean; imageGallery: Array<{ url: string; label: string; isCover: boolean; publicId: string | null }> };
};
type RouteSuggestion = { source: string; destination: string };
type PlaceHint = { type: "city" | "point"; name: string; city: string; upcomingTrips: number };

export function BusSearchResults({ trips, source, destination, fromType, toType, date, seats, isLoggedIn, canBook, hindi, stopsSearchEnabled, routeSuggestions = [], didYouMeanFrom = [], didYouMeanTo = [] }: {
  trips: TripResult[];
  source?: string;
  destination?: string;
  fromType?: "city" | "point";
  toType?: "city" | "point";
  date?: string;
  seats?: string;
  isLoggedIn: boolean;
  canBook: boolean;
  hindi: boolean;
  stopsSearchEnabled: boolean;
  routeSuggestions?: RouteSuggestion[];
  didYouMeanFrom?: PlaceHint[];
  didYouMeanTo?: PlaceHint[];
}) {
  const emptyContent = stopsSearchEnabled && source && destination ? <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
    <p className="font-semibold text-gray-900">No buses found from {source} to {destination}</p>
    {(didYouMeanFrom.length > 0 || didYouMeanTo.length > 0) && <div className="mt-4 space-y-2 text-sm text-gray-700">{didYouMeanFrom.length > 0 && <p>Did you mean From: {didYouMeanFrom.map((place) => { const query = new URLSearchParams({ source: place.name, destination, fromType: place.type, ...(toType ? { toType } : {}), ...(date ? { date } : {}) }); return <Link key={`${place.type}-${place.name}`} href={`/search?${query}`} className="mx-1 font-semibold text-brand-700 underline underline-offset-2">{titleCasePlace(place.name)}</Link>; })}?</p>}{didYouMeanTo.length > 0 && <p>Did you mean To: {didYouMeanTo.map((place) => { const query = new URLSearchParams({ source, destination: place.name, ...(fromType ? { fromType } : {}), toType: place.type, ...(date ? { date } : {}) }); return <Link key={`${place.type}-${place.name}`} href={`/search?${query}`} className="mx-1 font-semibold text-brand-700 underline underline-offset-2">{titleCasePlace(place.name)}</Link>; })}?</p>}</div>}
    {routeSuggestions.length > 0 && <div className="mt-4"><p className="text-sm text-gray-600">Try buses that serve one of those places:</p><div className="mt-2 flex flex-wrap justify-center gap-2">{routeSuggestions.map((route) => {
      const query = new URLSearchParams({ source: route.source, destination: route.destination, ...(date ? { date } : {}) });
      return <Link key={`${route.source}-${route.destination}`} className="rounded-full bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800" href={`/search?${query}`}>{route.source} → {route.destination}</Link>;
    })}</div></div>}
    <Link href="/search#results" className="mt-5 inline-flex rounded-lg bg-orange-600 px-4 py-2 font-semibold text-white">Browse all buses</Link>
  </div> : <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-600">No buses found for this route/date.</div>;

  return <SearchFilters trips={trips} emptyContent={emptyContent}>{(visibleTrips) => <div className="space-y-4">
    {visibleTrips.map((trip) => {
      const detailQuery = new URLSearchParams({ ...(source ? { source } : {}), ...(destination ? { destination } : {}), ...(fromType ? { fromType } : {}), ...(toType ? { toType } : {}), ...(date ? { date } : {}), ...(seats ? { seats } : {}) });
      return <Link key={trip.id} href={`/trip/${encodeURIComponent(trip.id)}?${detailQuery}`} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition hover:border-orange-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600">
        <div className="relative h-28 bg-orange-50 sm:h-36"><BusPhotoFrame url={trip.bus.imageGallery[0]?.url} alt={`${trip.bus.operator} ${trip.bus.busNumber}`} width={800} aspect="video" className="h-full w-full" /><span className="absolute left-3 top-3 rounded-md bg-orange-600 px-2.5 py-1 text-xs font-semibold text-white">{trip.bus.type.replace(/_/g, " ")}</span>{trip.bus.isSoldOut && <span className="absolute right-3 top-3 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">Sold out</span>}</div>
        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold text-gray-950">{trip.bus.operator}</p><span className="text-xs text-gray-500">{trip.bus.busNumber}</span></div><div className="text-right"><p className="text-xs text-gray-500">{source && destination ? "Fare for searched route" : "Starting from"}</p><p className="text-2xl font-semibold text-orange-600">&#8377;{trip.fare.toString()} <span className="text-xs font-normal text-gray-500">per seat</span></p></div></div>
          {stopsSearchEnabled && source && destination ? <><p className="mt-4 break-words font-semibold text-gray-950">{titleCasePlace(trip.routeSource)} &rarr; {titleCasePlace(trip.routeDestination)}</p><p className="mt-1 break-words text-sm text-gray-700">Your journey: {titleCasePlace(trip.searchedFrom)} &rarr; {titleCasePlace(trip.searchedTo)}</p>{(trip.searchedFromPoint || trip.searchedToPoint) && <p className="mt-1 break-words text-sm font-medium text-orange-800">{trip.searchedFromPoint ? `Pickup: ${titleCasePlace(trip.searchedFromPoint)}` : `Pickup: ${titleCasePlace(trip.searchedFrom)}`}{" · "}{trip.searchedToPoint ? `Drop: ${titleCasePlace(trip.searchedToPoint)}` : `Drop: ${titleCasePlace(trip.searchedTo)}`}</p>}<div className="mt-3 flex flex-wrap items-center gap-2 text-sm">{trip.journeyStops.map((stop, index) => <span key={`${stop.city}-${index}`} className={`rounded-full px-2.5 py-1 ${stop.city.trim().toLowerCase() === trip.searchedFrom.trim().toLowerCase() || stop.city.trim().toLowerCase() === trip.searchedTo.trim().toLowerCase() ? "bg-orange-600 font-semibold text-white" : "bg-gray-100 text-gray-700"}`}>{titleCasePlace(stop.city)}{stop.time ? ` · ${stop.time}` : ""}{index < trip.journeyStops.length - 1 ? " →" : ""}</span>)}</div><div className="mt-3 space-y-1 text-sm text-gray-700">{trip.segmentFromTime && trip.segmentToTime ? <><p>Departs {titleCasePlace(trip.searchedFrom)} at {trip.segmentFromTime}</p><p>Reaches {titleCasePlace(trip.searchedTo)} at {trip.segmentToTime}</p>{trip.segmentDuration && <p>Journey duration: {trip.segmentDuration}</p>}</> : <p>Bus departs {titleCasePlace(trip.routeSource)} at {trip.originTime ?? new Date(trip.departureTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p>}</div></> : <><div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-orange-50/60 p-3 sm:gap-4"><div><p className="text-lg font-semibold text-gray-950">{new Date(trip.departureTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p><p className="truncate text-xs text-gray-600">{titleCasePlace(trip.searchedFrom)}</p></div><div className="min-w-12 text-center text-xs text-gray-500">{Math.floor((new Date(trip.arrivalTime).getTime() - new Date(trip.departureTime).getTime()) / 3_600_000)}h {Math.floor(((new Date(trip.arrivalTime).getTime() - new Date(trip.departureTime).getTime()) % 3_600_000) / 60_000)}m<div className="mt-1 border-t border-dashed border-orange-400" /></div><div className="text-right"><p className="text-lg font-semibold text-gray-950">{new Date(trip.arrivalTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })}</p><p className="truncate text-xs text-gray-600">{titleCasePlace(trip.searchedTo)}</p></div></div><p className="mt-3 text-sm text-gray-600">{titleCasePlace(trip.searchedFrom)} &rarr; {titleCasePlace(trip.searchedTo)}</p></>}
          {trip.bus.description && <p className="mt-2 line-clamp-2 text-sm text-gray-700">{trip.bus.description}</p>}<p className="mt-2 text-sm font-medium text-orange-700">{trip.availableSeats} seats left for this stretch</p>
          {trip.availableFromSuggestion && <span className="mt-2 inline-block text-sm font-semibold text-brand-700">Seats free from {trip.availableFromSuggestion}. Open trip details to see this route.</span>}
          <span className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white group-hover:bg-orange-700">View Bus &amp; Book &rarr;</span>
        </div>
      </Link>;
    })}
  </div>}</SearchFilters>;
}
