"use client";

import Link from "next/link";
import { SearchFilters, type FilterTrip } from "@/app/search/SearchFilters";
import { formatDateTime } from "@/lib/formatDate";
import type { PlaceCandidate } from "@/lib/placeMatching";

export type BrowseTrip = FilterTrip & {
  arrivalTime: string;
  from: string;
  to: string;
  source: string;
  destination: string;
  busNumber: string;
  travelDate: string;
};

export function TripBrowser({ trips, places, source, destination, date }: {
  trips: BrowseTrip[];
  places: PlaceCandidate[];
  source: string;
  destination: string;
  date: string;
}) {
  return <>
    <form action="/trips" method="get" className="mb-5 grid min-w-0 gap-3 rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
      <label className="min-w-0 text-sm font-semibold text-[#514A43]">From<input list="trip-place-options" name="source" defaultValue={source} placeholder="Any city" className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-[#DCD5CB] px-3 font-normal" /></label>
      <label className="min-w-0 text-sm font-semibold text-[#514A43]">To<input list="trip-place-options" name="destination" defaultValue={destination} placeholder="Any city" className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-[#DCD5CB] px-3 font-normal" /></label>
      <label className="min-w-0 text-sm font-semibold text-[#514A43]">Date<input type="date" name="date" defaultValue={date} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-[#DCD5CB] px-3 font-normal" /></label>
      <datalist id="trip-place-options">{places.map((place) => <option key={`${place.type}-${place.slug}-${place.city}`} value={place.name} />)}</datalist>
      <button type="submit" className="min-h-11 rounded-full bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700">Search trips</button>
    </form>
    <SearchFilters trips={trips} emptyContent={<p className="rounded-2xl border border-dashed border-[#D9D2C8] bg-white p-7 text-center text-sm text-[#68645E]">No upcoming trips match this search.</p>}>
      {(visibleTrips) => <div className="space-y-3">{visibleTrips.map((trip) => {
        const query = new URLSearchParams({ source: trip.source, destination: trip.destination, date: trip.travelDate });
        return <article key={trip.id} className="min-w-0 rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="break-words font-semibold">{trip.from} <span className="text-brand-700">→</span> {trip.to}</h2><p className="mt-1 break-words text-sm text-[#68645E]">{trip.bus.operator} · {trip.busNumber} · {trip.bus.type.replaceAll("_", " ")}</p></div>
            <p className="shrink-0 font-bold text-brand-700">₹{trip.fare} <span className="text-xs font-normal text-[#68645E]">per seat</span></p>
          </div>
          <div className="mt-3 grid gap-2 text-sm text-[#514A43] min-[360px]:grid-cols-2"><p><span className="text-[#77716A]">Departure</span><br />{formatDateTime(trip.departureTime)}</p><p><span className="text-[#77716A]">Arrival</span><br />{formatDateTime(trip.arrivalTime)}</p><p><span className="text-[#77716A]">Seats left</span><br />{trip.availableSeats}</p></div>
          <Link href={`/trip/${encodeURIComponent(trip.id)}?${query.toString()}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-brand-600 px-4 font-semibold text-white hover:bg-brand-700">View Bus &amp; Book →</Link>
        </article>;
      })}</div>}
    </SearchFilters>
  </>;
}
