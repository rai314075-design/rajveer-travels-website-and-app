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
  bus: { operator: string; busNumber: string; description: string | null; type: string; amenities: string[]; hasWifi: boolean; hasChargingPoints: boolean; routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; time: string | null }> };
  route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null; pickupAddress: string | null; pickupMapsUrl: string | null; dropAddress: string | null; dropMapsUrl: string | null };
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  fare: number;
  baseFare: number;
  seats: Array<{ id: string; seatNumber: string; status: string; seatTemplateId: string; type?: "SEAT" | "SLEEPER" }>;
  searchedFromKm: number;
  searchedToKm: number;
  searchedFromCity: string;
  searchedToCity: string;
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
  const availability = useQuery({
    queryKey: ["trip-availability", tripId],
    queryFn: async () => { const response = await fetch(`/api/trips/${encodeURIComponent(tripId)}/availability`, { cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not load route availability"); return data as { stretches: { from: { city: string; name: string }; to: { city: string; name: string }; fromKm: number; toKm: number; freeSeatNumbers: string[] }[] }; },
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
    const params = new URLSearchParams({ seats: selectedSeats.join(",") });
    router.push(`/trip/${encodeURIComponent(tripId)}/boarding?${params.toString()}`);
  };

  return <div className="min-h-screen bg-gray-50"><div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
    <a href="/search" className="text-sm font-medium text-brand-700">← Back to available buses</a>
    <header className="mt-4 mb-6 rounded-2xl bg-gray-950 p-6 text-white shadow-lg sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">Choose your seat</p>
      <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{trip.bus.operator} · {trip.bus.busNumber}</h1>
      <p className="mt-2 text-lg text-gray-200">{trip.route.source} → {trip.route.destination}</p>
      <p className="mt-2 text-sm text-gray-300">{trip.travelDate} · {trip.departureTime}–{trip.arrivalTime} · Starting from ₹{trip.baseFare} per seat</p>
      <p className="mt-2 text-sm text-gray-300">Showing seats for {activeFromCity} → {activeToCity}</p>
    </header>

    {!userId ? <section className="rounded-xl border border-red-200 bg-red-50 p-6"><h2 className="text-xl font-bold">Please log in to select seats</h2><a href={`/api/auth/login?returnTo=${encodeURIComponent(`/trip/${tripId}`)}`} className="mt-3 inline-block text-brand-700 underline">Log in to continue</a></section> : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      {availabilityError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 lg:col-span-2">{availabilityError}</p>}
      <div className="space-y-4">
        <section className="rounded-xl border bg-white p-4"><p className="mb-3 text-sm font-semibold">Seats free between stops</p><div className="flex gap-2 overflow-x-auto pb-1">{availability.data?.stretches.map((stretch) => <button key={`${stretch.fromKm}-${stretch.toKm}`} type="button" onClick={() => chooseStretch(stretch)} className={`min-w-40 rounded-lg border p-3 text-left text-sm ${activeFromKm === stretch.fromKm && activeToKm === stretch.toKm ? "border-brand-500 bg-brand-50" : "border-gray-200"}`}><span className="block font-semibold">{stretch.from.city} → {stretch.to.city}</span><span className="text-gray-600">{stretch.freeSeatNumbers.length} free</span></button>)}</div>{availability.isError && <p className="mt-2 text-sm text-amber-700">Route availability is temporarily unavailable.</p>}</section>
        <SeatMap key={`${activeFromKm}-${activeToKm}`} tripId={tripId} fromKm={activeFromKm} toKm={activeToKm} onSeatSelect={handleSeatSelect} onSeatDeselect={handleSeatDeselect} onInspectSeat={setInspectedSeat} initialSelection={selectedSeats} />
        {inspectedSeat && <section className="rounded-xl border bg-white p-4 shadow-sm"><h3 className="font-semibold">Seat {inspectedSeat.seatNumber} route timeline</h3><div className="mt-3 space-y-2 text-sm">{(inspectedSeat.blockedSegments ?? []).map((segment, index) => { const next = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) > segment.toKm && Number(point.distanceFromStartKm) < activeToKm); return segment.kind === "HELD" ? <p key={index}>Temporarily held on {segment.fromName} → {segment.toName}.</p> : <p key={index}>Booked {segment.fromName} → {segment.toName}.{segment.toKm < activeToKm ? ` Free ${segment.toName} → ${next?.name ?? activeToCity}.` : ""}</p>; })}</div></section>}
      </div>
      <aside className="sticky top-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Your selection</p><h2 className="mt-2 text-xl font-bold text-gray-950">{selectedSeats.length} seat{selectedSeats.length === 1 ? "" : "s"} selected</h2><div className="mt-4 flex flex-wrap gap-2">{selectedSeats.map((seatId) => { const seat = trip.seats.find((item) => item.seatTemplateId === seatId); return seat ? <span key={seatId} className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800">{seat.seatNumber} · {seat.type === "SLEEPER" ? "Sleeper" : "Seater"}</span> : null; })}</div><button type="button" onClick={continueToBoarding} disabled={!selectedSeats.length} className="mt-5 w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50">Continue</button></aside>
    </div>}
  </div></div>;
}
