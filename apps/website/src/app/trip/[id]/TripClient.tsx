"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { clearSeatCart, toggleSeat } from "@rajveer/shared";
import type { RootState } from "@rajveer/shared";
import type { SeatState } from "@/types/seat";
import { SeatMap } from "@/components/seats/SeatMap";

interface TripData {
  id: string;
  bus: { operator: string; busNumber: string; registrationNumber: string | null; supportPhone: string | null; description: string | null; type: string; amenities: string[]; hasWifi: boolean; hasChargingPoints: boolean; images: string[]; cancellationPolicy: string | null; luggagePolicy: string | null; boardingInstructions: string | null; routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; distanceKm: number | null; fare: number; order: number; time: string | null }> };
  route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null; pickupAddress: string | null; pickupMapsUrl: string | null; dropAddress: string | null; dropMapsUrl: string | null };
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  fare: number;
  baseFare: number;
  durationMinutes: number;
  dateParam: string;
  requestedSeats: string;
  seats: Array<{ id: string; seatNumber: string; status: string; seatTemplateId: string; type?: "SEAT" | "SLEEPER" }>;
  searchedFromKm: number;
  searchedToKm: number;
  searchedFromCity: string;
  searchedToCity: string;
}

type PreviewSeat = { seatTemplateId: string; seatNumber: string; status: string; deck: "LOWER" | "UPPER"; type: string; xPosition: number; yPosition: number; colSpan: number; rowSpan: number };

function busTypeLabel(type: string) {
  const [conditioning, layout] = type.split("_");
  return `${conditioning === "NON" ? "Non-AC" : conditioning === "AC" ? "AC" : conditioning} ${layout === "SLEEPER" ? "Sleeper" : "Seater"}`;
}

function ReadOnlySeatPreview({ tripId, fromKm, toKm }: { tripId: string; fromKm: number; toKm: number }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["trip-seat-preview", tripId, fromKm, toKm],
    queryFn: async () => {
      const response = await fetch(`/api/seats/status?tripId=${encodeURIComponent(tripId)}&fromKm=${fromKm}&toKm=${toKm}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Seat preview is unavailable");
      return body as { seats: PreviewSeat[]; availableSeats: number; totalSeats: number };
    },
    refetchInterval: 20_000,
  });
  if (isLoading) return <div className="h-36 animate-pulse rounded-xl bg-gray-100" aria-label="Loading seat map preview" />;
  if (isError || !data?.seats.length) return null;
  const decks = [...new Set(data.seats.map((seat) => seat.deck))];
  return <section className="rounded-2xl border bg-white p-4 sm:p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-bold">Seat map preview</h2><p className="text-sm text-gray-600">{data.availableSeats} of {data.totalSeats} seats available for this stretch</p></div><span className="text-xs text-gray-500">Preview only</span></div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600"><span>Available</span><span>Held or booked</span></div><div className="mt-4 grid gap-4 sm:grid-cols-2">{decks.map((deck) => { const seats = data.seats.filter((seat) => seat.deck === deck); const columns = Math.max(4, ...seats.map((seat) => seat.xPosition + seat.colSpan)); const rows = Math.max(1, ...seats.map((seat) => seat.yPosition + seat.rowSpan)); return <div key={deck} className="rounded-xl border bg-gray-50 p-3"><p className="mb-2 text-xs font-semibold text-gray-600">{deck === "LOWER" ? "Lower deck" : "Upper deck"}</p><div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, 2rem)` }}>{seats.map((seat) => <span key={seat.seatTemplateId} title={`${seat.seatNumber}: ${seat.status}`} className={`flex items-center justify-center rounded-md border text-[10px] font-semibold ${seat.status === "AVAILABLE" ? "border-green-200 bg-green-50 text-green-800" : "border-gray-300 bg-gray-200 text-gray-500"}`} style={{ gridColumn: `${seat.xPosition + 1} / span ${seat.colSpan}`, gridRow: `${seat.yPosition + 1} / span ${seat.rowSpan}` }}>{seat.seatNumber}</span>)}</div></div>; })}</div></section>;
}

export function TripClient({ trip, userId, tripId }: { trip: TripData; userId: string | null; tripId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useDispatch();
  const selectedSeats = useSelector((state: RootState) => state.seatCart.tripId === tripId ? state.seatCart.seatTemplateIds : []);
  const [activeStretch, setActiveStretch] = useState<{ fromKm: number; toKm: number; fromCity: string; toCity: string } | null>(null);
  const [inspectedSeat, setInspectedSeat] = useState<SeatState | null>(null);
  const activeFromKm = activeStretch?.fromKm ?? trip.searchedFromKm;
  const activeToKm = activeStretch?.toKm ?? trip.searchedToKm;
  const activeFromCity = activeStretch?.fromCity ?? trip.searchedFromCity;
  const activeToCity = activeStretch?.toCity ?? trip.searchedToCity;
  const availabilityError = searchParams.get("availabilityError");
  const searchedPickup = trip.bus.routePoints.find((point) => point.type === "PICKUP" && point.city.toLowerCase() === activeFromCity.toLowerCase());
  const searchedDrop = trip.bus.routePoints.find((point) => point.type === "DROP" && point.city.toLowerCase() === activeToCity.toLowerCase());
  const requestedSeatCount = Math.min(6, Math.max(1, Number.parseInt(trip.requestedSeats, 10) || 1));
  const searchedFare = useQuery({
    queryKey: ["trip-detail-fare", tripId, searchedPickup?.id, searchedDrop?.id, requestedSeatCount],
    enabled: Boolean(searchedPickup && searchedDrop),
    queryFn: async () => {
      const query = new URLSearchParams({ pickupId: searchedPickup!.id, dropId: searchedDrop!.id, seatCount: String(requestedSeatCount) });
      const response = await fetch(`/api/trips/${encodeURIComponent(tripId)}/fare?${query}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not calculate the searched route fare.");
      return body as { farePerSeat: number; totalAmount: number; distanceKm: number };
    },
  });
  const availability = useQuery({
    queryKey: ["trip-availability", tripId],
    queryFn: async () => { const response = await fetch(`/api/trips/${encodeURIComponent(tripId)}/availability`, { cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not load route availability"); return data as { stretches: { from: { city: string; name: string }; to: { city: string; name: string }; fromKm: number; toKm: number; freeSeatNumbers: string[] }[] }; },
    refetchInterval: 20_000,
  });
  const seatStatus = useQuery({
    queryKey: ["trip-seat-count", tripId, activeFromKm, activeToKm],
    queryFn: async () => {
      const response = await fetch(`/api/seats/status?tripId=${encodeURIComponent(tripId)}&fromKm=${activeFromKm}&toKm=${activeToKm}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not check seat availability");
      return body as { availableSeats: number; totalSeats: number };
    },
    refetchInterval: 20_000,
  });
  const handleSeatSelect = (seatIds: string[]) => seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId })));
  const handleSeatDeselect = (seatIds: string[]) => seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId })));
  const chooseStretch = (stretch: { from: { city: string }; to: { city: string }; fromKm: number; toKm: number }) => {
    setActiveStretch({ fromKm: stretch.fromKm, toKm: stretch.toKm, fromCity: stretch.from.city, toCity: stretch.to.city });
    setInspectedSeat(null);
    dispatch(clearSeatCart());
    const url = new URL(window.location.href);
    url.searchParams.set("source", stretch.from.city);
    url.searchParams.set("destination", stretch.to.city);
    window.history.replaceState({}, "", url.toString());
  };
  const continueToBoarding = () => {
    if (!selectedSeats.length) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("seats", selectedSeats.join(","));
    router.push(`/trip/${encodeURIComponent(tripId)}/boarding?${params.toString()}`);
  };
  const activeAvailability = availability.data?.stretches.find((stretch) => stretch.fromKm === activeFromKm && stretch.toKm === activeToKm);
  const availableForStretch = seatStatus.data?.availableSeats ?? activeAvailability?.freeSeatNumbers.length ?? null;
  const timelineStops = [...new Map([...trip.bus.routePoints].sort((a, b) => a.order - b.order || a.distanceFromStartKm - b.distanceFromStartKm).map((point) => [point.order, point] as const)).values()];
  const durationLabel = `${Math.floor(trip.durationMinutes / 60)}h ${trip.durationMinutes % 60}m`;
  const amenities = [...new Set([...trip.bus.amenities.filter(Boolean), ...(trip.bus.hasWifi ? ["Wi-Fi"] : []), ...(trip.bus.hasChargingPoints ? ["Charging points"] : [])])];
  const detailsQuery = new URLSearchParams(searchParams.toString());
  detailsQuery.set("source", activeFromCity);
  detailsQuery.set("destination", activeToCity);
  detailsQuery.set("date", trip.dateParam);

  return <div className="min-h-screen bg-gray-50 pb-24"><div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
    <a href="/search" className="text-sm font-medium text-brand-700">← Back to available buses</a>
    <header className="mt-4 mb-6 rounded-2xl bg-gray-950 p-6 text-white shadow-lg sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">Bus and trip details</p>
      <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{trip.bus.operator} · {trip.bus.busNumber}</h1>
      <p className="mt-2 text-lg text-gray-200">{trip.route.source} → {trip.route.destination}</p>
      <p className="mt-2 text-sm text-gray-300">{busTypeLabel(trip.bus.type)} · Registration {trip.bus.registrationNumber || trip.bus.busNumber}</p>
      <p className="mt-1 text-sm text-gray-300">{trip.travelDate} · {trip.departureTime}–{trip.arrivalTime} · Starting from ₹{trip.baseFare} per seat</p>
      <p className="mt-2 text-sm text-gray-300">Showing seats for {activeFromCity} → {activeToCity}</p>
    </header>

    {trip.bus.images.length > 0 && <section aria-label="Bus photo gallery" className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">{trip.bus.images.slice(0, 6).map((image, index) => <img key={`${image}-${index}`} src={image} alt={`${trip.bus.operator} bus photo ${index + 1}`} className="h-40 w-full rounded-xl object-cover sm:h-52" loading={index > 0 ? "lazy" : "eager"} />)}</section>}
    <div className="mb-5 grid gap-4 lg:grid-cols-2">
      <section className="rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Trip details</h2><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><p className="text-gray-500">Bus</p><p className="font-semibold">{trip.bus.operator}</p></div><div><p className="text-gray-500">Type</p><p className="font-semibold">{trip.bus.type.replace(/_/g, " ")}</p></div><div><p className="text-gray-500">Registration</p><p className="font-semibold">{trip.bus.registrationNumber || trip.bus.busNumber}</p></div><div><p className="text-gray-500">Date</p><p className="font-semibold">{trip.travelDate}</p></div><div><p className="text-gray-500">Departure</p><p className="font-semibold">{trip.departureTime}</p></div><div><p className="text-gray-500">Arrival</p><p className="font-semibold">{trip.arrivalTime}</p></div><div><p className="text-gray-500">Duration</p><p className="font-semibold">{durationLabel}</p></div></div>{trip.bus.description && <p className="mt-4 text-sm leading-6 text-gray-700">{trip.bus.description}</p>}<p className="mt-3 text-sm"><span className="text-gray-500">Pickup:</span> <strong>{searchedPickup?.name ?? trip.route.pickupPoint ?? searchedFrom}</strong></p><p className="mt-1 text-sm"><span className="text-gray-500">Drop:</span> <strong>{searchedDrop?.name ?? trip.route.dropPoint ?? searchedTo}</strong></p></section>
      <section className="rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Fare</h2><p className="mt-2 text-2xl font-extrabold text-brand-700">Starting from ₹{trip.baseFare}</p>{searchedPickup && searchedDrop && <div className="mt-3 rounded-xl bg-brand-50 p-3 text-sm"><p className="font-semibold">{searchedFrom} → {searchedTo}</p>{searchedFare.isLoading ? <p className="mt-1 animate-pulse text-gray-500">Calculating fare…</p> : searchedFare.data ? <><p className="mt-1">₹{searchedFare.data.farePerSeat} per seat · {searchedFare.data.distanceKm} km</p>{requestedSeatCount > 1 && <p className="font-semibold">For {requestedSeatCount} seats: ₹{searchedFare.data.totalAmount}</p>}</> : searchedFare.isError ? <p className="mt-1 text-amber-800">{searchedFare.error.message}</p> : null}</div>}</section>
    </div>
    {timelineStops.length > 0 && <section className="mb-5 rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Route timeline</h2><ol className="mt-4 space-y-0">{timelineStops.map((point, index) => { const boarding = point.city.toLowerCase() === activeFromCity.toLowerCase(); const dropping = point.city.toLowerCase() === activeToCity.toLowerCase(); const stopTime = point.time || (index === 0 ? trip.departureTime : index === timelineStops.length - 1 ? trip.arrivalTime : null); return <li key={`${point.order}-${point.city}`} className="grid grid-cols-[1.5rem_1fr_auto] gap-3 pb-4 last:pb-0"><div className="flex flex-col items-center"><span className={`mt-1 h-3 w-3 rounded-full ${boarding ? "bg-brand-600" : dropping ? "bg-orange-500" : "bg-gray-300"}`} />{index < timelineStops.length - 1 && <span className="mt-1 w-px flex-1 bg-gray-200" />}</div><div><p className="font-semibold">{point.city} <span className="font-normal text-gray-600">· {point.name}</span></p>{stopTime && <p className="text-xs text-gray-500">{stopTime} · {point.distanceFromStartKm} km from origin</p>}{boarding && <span className="mt-1 inline-block rounded-full bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">Your boarding point</span>}{dropping && <span className="mt-1 ml-1 inline-block rounded-full bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-700">Your drop point</span>}</div><p className="text-right text-sm font-semibold">₹{point.fare} <span className="block text-[10px] font-normal text-gray-500">from origin</span></p></li>; })}</ol></section>}
    {amenities.length > 0 && <section className="mb-5 rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Amenities</h2><ul className="mt-3 flex flex-wrap gap-2">{amenities.map((amenity) => <li key={amenity} className="rounded-full bg-green-50 px-3 py-1.5 text-sm font-medium text-green-800">{amenity}</li>)}</ul></section>}
    {(trip.bus.cancellationPolicy || trip.bus.luggagePolicy || trip.bus.boardingInstructions) && <section className="mb-5 grid gap-3 sm:grid-cols-3">{trip.bus.cancellationPolicy && <article className="rounded-2xl border bg-white p-4"><h2 className="font-bold">Cancellation and refund</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-gray-700">{trip.bus.cancellationPolicy}</p></article>}{trip.bus.luggagePolicy && <article className="rounded-2xl border bg-white p-4"><h2 className="font-bold">Luggage policy</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-gray-700">{trip.bus.luggagePolicy}</p></article>}{trip.bus.boardingInstructions && <article className="rounded-2xl border bg-white p-4"><h2 className="font-bold">Boarding instructions</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-gray-700">{trip.bus.boardingInstructions}</p></article>}</section>}
    {(trip.bus.supportPhone || trip.bus.ownerPhone) && <section className="mb-5 rounded-2xl border bg-white p-5"><h2 className="font-bold">Operator support</h2><p className="mt-1 text-sm text-gray-600">{trip.bus.operator}</p><a className="mt-2 inline-block font-semibold text-brand-700 underline" href={`tel:${trip.bus.supportPhone ?? trip.bus.ownerPhone}`}>{trip.bus.supportPhone ?? trip.bus.ownerPhone}</a></section>}
    <ReadOnlySeatPreview tripId={tripId} fromKm={activeFromKm} toKm={activeToKm} />

    {!userId ? <section id="seat-selection" className="rounded-xl border border-red-200 bg-red-50 p-6"><h2 className="text-xl font-bold">Please log in to select seats</h2><a href={`/api/auth/login?returnTo=${encodeURIComponent(`/trip/${tripId}?${detailsQuery.toString()}`)}`} className="mt-3 inline-block text-brand-700 underline">Log in to continue</a></section> : <div id="seat-selection" className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      {availabilityError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 lg:col-span-2">{availabilityError}</p>}
      <div className="space-y-4">
        <section className="rounded-xl border bg-white p-4"><p className="mb-3 text-sm font-semibold">Seats free between stops</p><div className="flex gap-2 overflow-x-auto pb-1">{availability.data?.stretches.map((stretch) => <button key={`${stretch.fromKm}-${stretch.toKm}`} type="button" onClick={() => chooseStretch(stretch)} className={`min-w-40 rounded-lg border p-3 text-left text-sm ${activeFromKm === stretch.fromKm && activeToKm === stretch.toKm ? "border-brand-500 bg-brand-50" : "border-gray-200"}`}><span className="block font-semibold">{stretch.from.city} → {stretch.to.city}</span><span className="text-gray-600">{stretch.freeSeatNumbers.length} free</span></button>)}</div>{availability.isError && <p className="mt-2 text-sm text-amber-700">Route availability is temporarily unavailable.</p>}</section>
        <SeatMap key={`${activeFromKm}-${activeToKm}`} tripId={tripId} fromKm={activeFromKm} toKm={activeToKm} onSeatSelect={handleSeatSelect} onSeatDeselect={handleSeatDeselect} onInspectSeat={setInspectedSeat} initialSelection={selectedSeats} />
        {inspectedSeat && <section className="rounded-xl border bg-white p-4 shadow-sm"><h3 className="font-semibold">Seat {inspectedSeat.seatNumber} route timeline</h3><div className="mt-3 space-y-2 text-sm">{(inspectedSeat.blockedSegments ?? []).map((segment, index) => { const next = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) > segment.toKm && Number(point.distanceFromStartKm) < activeToKm); return segment.kind === "HELD" ? <p key={index}>Temporarily held on {segment.fromName} → {segment.toName}.</p> : <p key={index}>Booked {segment.fromName} → {segment.toName}.{segment.toKm < activeToKm ? ` Free ${segment.toName} → ${next?.name ?? activeToCity}.` : ""}</p>; })}</div></section>}
      </div>
      <aside className="sticky top-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Your selection</p><h2 className="mt-2 text-xl font-bold text-gray-950">{selectedSeats.length} seat{selectedSeats.length === 1 ? "" : "s"} selected</h2><div className="mt-4 flex flex-wrap gap-2">{selectedSeats.map((seatId) => { const seat = trip.seats.find((item) => item.seatTemplateId === seatId); return seat ? <span key={seatId} className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800">{seat.seatNumber} · {seat.type === "SLEEPER" ? "Sleeper" : "Seater"}</span> : null; })}</div><button type="button" onClick={continueToBoarding} disabled={!selectedSeats.length} className="mt-5 w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50">Continue</button></aside>
    </div>}
    <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-white/95 px-4 py-3 shadow-lg backdrop-blur sm:px-6" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}><div className="mx-auto flex max-w-6xl items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs text-gray-500">{availableForStretch === 0 ? "Sold out for this stretch" : `${availableForStretch ?? "…"} seats available`}</p><p className="font-bold text-brand-700">From ₹{trip.baseFare}</p></div>{availableForStretch === 0 ? <span className="rounded-lg bg-gray-200 px-5 py-3 text-sm font-semibold text-gray-600">Sold out</span> : <button type="button" onClick={() => selectedSeats.length ? continueToBoarding() : document.getElementById("seat-selection")?.scrollIntoView({ behavior: "smooth", block: "start" })} disabled={seatStatus.isLoading && !selectedSeats.length} className="shrink-0 rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{selectedSeats.length ? `Continue with ${selectedSeats.length} seat${selectedSeats.length === 1 ? "" : "s"}` : "Select seats / Book now"}</button>}</div></div>
  </div></div>;
}
