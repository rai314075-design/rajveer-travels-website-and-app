"use client";

import { useMemo, useState } from "react";

type TripResult = {
  id: string;
  departureTime: string;
  arrivalTime: string;
  fare: number;
  availableSeats: number;
  availableFromSuggestion: string | null;
  searchedFrom: string;
  searchedTo: string;
  bus: { operator: string; busNumber: string; type: string; description: string | null; isSoldOut: boolean };
};

type SortBy = "time" | "price" | "seats";
type DepartureWindow = "all" | "early" | "morning" | "afternoon" | "evening";

const busTypes = ["AC_SEATER", "AC_SLEEPER", "NON_AC_SEATER", "NON_AC_SLEEPER"];

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(value));
}

function formatDuration(departure: string, arrival: string) {
  const minutes = Math.max(0, Math.round((new Date(arrival).getTime() - new Date(departure).getTime()) / 60_000));
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function matchesWindow(value: string, window: DepartureWindow) {
  if (window === "all") return true;
  const hour = new Date(value).getHours();
  if (window === "early") return hour < 6;
  if (window === "morning") return hour >= 6 && hour < 12;
  if (window === "afternoon") return hour >= 12 && hour < 18;
  return hour >= 18;
}

export function BusSearchResults({ trips, source, destination, date, isLoggedIn, canBook, hindi }: {
  trips: TripResult[];
  source?: string;
  destination?: string;
  date?: string;
  isLoggedIn: boolean;
  canBook: boolean;
  hindi: boolean;
}) {
  const [sortBy, setSortBy] = useState<SortBy>("time");
  const [busType, setBusType] = useState("all");
  const [departureWindow, setDepartureWindow] = useState<DepartureWindow>("all");
  const filteredTrips = useMemo(() => trips
    .filter((trip) => (busType === "all" || trip.bus.type === busType) && matchesWindow(trip.departureTime, departureWindow))
    .sort((a, b) => sortBy === "price" ? a.fare - b.fare : sortBy === "seats" ? b.availableSeats - a.availableSeats : new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()),
  [trips, busType, departureWindow, sortBy]);

  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium text-gray-600">{source && destination && date ? `${source} → ${destination} · ${date}` : "Available buses"}</p>
      <p aria-live="polite" className="text-sm text-gray-500">{filteredTrips.length} result{filteredTrips.length === 1 ? "" : "s"}</p>
    </div>

    <details className="mb-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <summary className="min-h-11 cursor-pointer select-none font-semibold text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">Sort and filter buses</summary>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-gray-700">Sort by<select value={sortBy} onChange={(event) => setSortBy(event.target.value as SortBy)} className="mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"><option value="time">Departure time</option><option value="price">Lowest price</option><option value="seats">Most seats left</option></select></label>
        <label className="text-sm font-medium text-gray-700">Bus type<select value={busType} onChange={(event) => setBusType(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"><option value="all">All bus types</option>{busTypes.map((type) => <option key={type} value={type}>{type.replace(/_/g, " ")}</option>)}</select></label>
        <label className="text-sm font-medium text-gray-700">Departure time<select value={departureWindow} onChange={(event) => setDepartureWindow(event.target.value as DepartureWindow)} className="mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"><option value="all">Any time</option><option value="early">Before 6 am</option><option value="morning">6 am–12 pm</option><option value="afternoon">12–6 pm</option><option value="evening">After 6 pm</option></select></label>
      </div>
    </details>

    {filteredTrips.length === 0 ? <div className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-12 text-center"><p className="font-semibold text-gray-900">{trips.length ? "No buses match these filters" : hindi ? "इस मार्ग और तारीख के लिए कोई बस नहीं मिली।" : "No buses found for this route/date."}</p><p className="mt-1 text-sm text-gray-600">{trips.length ? "Try changing the bus type or departure time." : "Try another route or travel date."}</p></div> : <div className="space-y-3">
      {filteredTrips.map((trip) => <article key={trip.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="break-words font-bold text-gray-950">{trip.bus.operator} · {trip.bus.busNumber}</h2><span className="mt-2 inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">{trip.bus.type.replace(/_/g, " ")}</span></div>
          <div className="text-right"><p className="text-xs text-gray-500">Starting from</p><p className="text-2xl font-extrabold text-brand-700">₹{trip.fare}</p></div>
        </div>
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-gray-50 p-3 sm:gap-4 sm:p-4">
          <div><p className="text-lg font-bold text-gray-950">{formatTime(trip.departureTime)}</p><p className="truncate text-xs text-gray-600">{trip.searchedFrom}</p></div>
          <div className="text-center"><p className="text-xs font-medium text-gray-600">{formatDuration(trip.departureTime, trip.arrivalTime)}</p><div className="my-1 h-px w-12 bg-gray-300 sm:w-20" /></div>
          <div className="text-right"><p className="text-lg font-bold text-gray-950">{formatTime(trip.arrivalTime)}</p><p className="truncate text-xs text-gray-600">{trip.searchedTo}</p></div>
        </div>
        {trip.bus.description && <p className="mt-3 line-clamp-2 text-sm text-gray-700">{trip.bus.description}</p>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className={`text-sm font-semibold ${trip.availableSeats ? "text-green-800" : "text-red-700"}`}>{trip.availableSeats} seats available for this stretch</p>
          <a href={canBook ? `/trip/${trip.id}?${new URLSearchParams({ ...(source ? { source } : {}), ...(destination ? { destination } : {}) }).toString()}` : isLoggedIn ? "/profile" : "/login"} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:w-auto">{canBook ? (hindi ? "सीट चुनें" : "Select seats") : isLoggedIn ? (hindi ? "फ़ोन सत्यापित करें" : "Verify to book") : (hindi ? "लॉग इन करें" : "Log in to book")}</a>
        </div>
      </article>)}
    </div>}
  </>;
}
