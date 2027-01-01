"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { clearSeatCart, setSeatCart, toggleSeat } from "@rajveer/shared";
import type { BusImage } from "@rajveer/shared";
import type { RootState } from "@rajveer/shared";
import type { SeatState } from "@/types/seat";
import { BookingStepIndicator } from "@/components/BookingStepIndicator";
import { uiCard, uiPage, uiPill, uiPrimaryAction } from "@/lib/uiTheme";
import { bookingPhoneVerificationHref, clearBookingProgress, readBookingProgress, saveBookingProgress } from "@/lib/bookingProgress";
import { titleCasePlace } from "@/lib/titleCase";

const SeatMap = dynamic(() => import("@/components/seats/SeatMap").then((module) => module.SeatMap), {
  ssr: false,
  loading: () => <div className="min-h-64 animate-pulse rounded-2xl border border-[#EAE5DD] bg-white p-4 text-sm text-[#77716A]">Loading seat map…</div>,
});

const BusPhotoGallery = dynamic(() => import("@/components/BusPhotoGallery").then((module) => module.BusPhotoGallery), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="mb-5 h-[180px] animate-pulse rounded-2xl bg-[#EEEAE4] sm:h-64" />,
});

interface TripData {
  id: string;
  bus: { operator: string; busNumber: string; registrationNumber: string | null; supportPhone: string | null; description: string | null; type: string; amenities: string[]; hasWifi: boolean; hasChargingPoints: boolean; images: string[]; imageGallery?: BusImage[]; cancellationPolicy: string | null; luggagePolicy: string | null; boardingInstructions: string | null; routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; distanceKm: number | null; fare: number; order: number; time: string | null }> };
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

function busTypeLabel(type: string) {
  const [conditioning, layout] = type.split("_");
  return `${conditioning === "NON" ? "Non-AC" : conditioning === "AC" ? "AC" : conditioning} ${layout === "SLEEPER" ? "Sleeper" : "Seater"}`;
}

export function TripClient({ trip, userId, phoneVerified, tripId }: { trip: TripData; userId: string; phoneVerified: boolean; tripId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useDispatch();
  const selectedSeats = useSelector((state: RootState) => state.seatCart.tripId === tripId ? state.seatCart.seatTemplateIds : []);
  const [seatCartReady, setSeatCartReady] = useState(false);
  const [activeStretch, setActiveStretch] = useState<{ fromKm: number; toKm: number; fromCity: string; toCity: string } | null>(null);
  const [inspectedSeat, setInspectedSeat] = useState<SeatState | null>(null);
  const activeFromKm = activeStretch?.fromKm ?? trip.searchedFromKm;
  const activeToKm = activeStretch?.toKm ?? trip.searchedToKm;
  const activeFromCity = activeStretch?.fromCity ?? trip.searchedFromCity;
  const activeToCity = activeStretch?.toCity ?? trip.searchedToCity;
  useEffect(() => {
    const progress = readBookingProgress();
    const urlSeatIds = (searchParams.get("bookingSeats") ?? "").split(",").filter(Boolean);
    if (progress?.tripId === tripId) dispatch(setSeatCart({ tripId, seatTemplateIds: progress.seatTemplateIds }));
    else if (urlSeatIds.length) dispatch(setSeatCart({ tripId, seatTemplateIds: urlSeatIds }));
    else if (progress) clearBookingProgress();
    setSeatCartReady(true);
  }, [dispatch, tripId, searchParams]);
  useEffect(() => {
    if (!seatCartReady) return;
    if (!selectedSeats.length) {
      clearBookingProgress();
      return;
    }
    saveBookingProgress({ tripId, seatTemplateIds: selectedSeats, source: activeFromCity, destination: activeToCity, date: trip.dateParam });
  }, [seatCartReady, selectedSeats, tripId, activeFromCity, activeToCity, trip.dateParam]);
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
  const handleSeatSelect = useCallback((seatIds: string[]) => seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId }))), [dispatch, tripId]);
  const handleSeatDeselect = useCallback((seatIds: string[]) => seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId }))), [dispatch, tripId]);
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
    params.set("source", activeFromCity);
    params.set("destination", activeToCity);
    params.set("date", trip.dateParam);
    params.set("seats", selectedSeats.join(","));
    const returnParams = new URLSearchParams(params);
    returnParams.set("bookingSeats", selectedSeats.join(","));
    const returnTo = `/trip/${encodeURIComponent(tripId)}?${returnParams.toString()}`;
    saveBookingProgress({ tripId, seatTemplateIds: selectedSeats, source: activeFromCity, destination: activeToCity, date: trip.dateParam });
    if (!phoneVerified) {
      router.replace(bookingPhoneVerificationHref(returnTo));
      return;
    }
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
  const imageGallery = trip.bus.imageGallery ?? trip.bus.images.map((url, index) => ({ url, label: "Other" as const, isCover: index === 0, publicId: null }));
  const selectionAmount = searchedFare.data && selectedSeats.length === requestedSeatCount ? searchedFare.data.totalAmount : null;

  return <main className={`min-h-screen bg-[#F8F7F3] ${uiPage}`}><div className="mx-auto w-full max-w-6xl flex-1 px-3 pb-32 pt-4 sm:px-6 sm:pb-24 sm:pt-8">
    <a href="/search" className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-brand-800 underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">← Back to available buses</a>
    <div className="mt-3"><BookingStepIndicator current="Seats" /></div>
    <header className={`mt-5 grid min-w-0 gap-4 overflow-hidden p-3 sm:gap-6 sm:p-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] ${uiCard}`}>
      <div className="min-w-0"><BusPhotoGallery images={imageGallery} busName={trip.bus.operator} /></div>
      <div className="min-w-0 p-2 sm:p-4">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Bus and trip details</p>
        <h1 className="mt-2 break-words font-serif text-2xl font-bold tracking-tight text-[#242321] sm:text-3xl">{trip.bus.operator}</h1>
        <div className="mt-3 flex flex-wrap gap-2"><span className={uiPill}>{busTypeLabel(trip.bus.type)}</span><span className="inline-flex min-h-11 items-center rounded-full bg-[#F6F2EC] px-4 text-sm font-semibold text-[#514A43]">{trip.bus.registrationNumber || trip.bus.busNumber}</span></div>
        <p className="mt-4 break-words text-base font-semibold text-[#242321] sm:text-lg">{titleCasePlace(trip.route.source)} <span className="text-brand-600">→</span> {titleCasePlace(trip.route.destination)}</p>
        <div className="mt-3 grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-2xl bg-[#FBF8F3] p-3 sm:p-4">
          <div><p className="text-xs text-[#77716A]">Departure</p><p className="font-bold text-[#242321]">{trip.departureTime}</p></div>
          <div className="min-w-0 text-center"><span aria-hidden="true" className="text-brand-600">────────→</span><p className="text-xs text-[#77716A]">{durationLabel}</p></div>
          <div className="text-right"><p className="text-xs text-[#77716A]">Arrival</p><p className="font-bold text-[#242321]">{trip.arrivalTime}</p></div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#68645E]"><span className="rounded-full bg-[#F6F2EC] px-3 py-2">{trip.travelDate}</span><span className="rounded-full bg-[#FFF4E8] px-3 py-2 font-semibold text-brand-800">From ₹{trip.baseFare} per seat</span></div>
        <p className="mt-3 text-sm text-[#68645E]">Showing seats for <span className="font-semibold text-[#242321]">{titleCasePlace(activeFromCity)} → {titleCasePlace(activeToCity)}</span></p>
      </div>
    </header>
    <div className="mb-5 mt-5 grid gap-4 lg:grid-cols-2">
      <section className={`p-4 sm:p-5 ${uiCard}`}><h2 className="font-serif text-xl font-bold text-[#242321]">Trip details</h2><div className="mt-3 grid grid-cols-1 gap-3 text-sm min-[360px]:grid-cols-2"><div><p className="text-[#77716A]">Bus</p><p className="font-semibold">{trip.bus.operator}</p></div><div><p className="text-[#77716A]">Type</p><p className="font-semibold">{trip.bus.type.replace(/_/g, " ")}</p></div><div><p className="text-[#77716A]">Registration</p><p className="font-semibold">{trip.bus.registrationNumber || trip.bus.busNumber}</p></div><div><p className="text-[#77716A]">Date</p><p className="font-semibold">{trip.travelDate}</p></div><div><p className="text-[#77716A]">Departure</p><p className="font-semibold">{trip.departureTime}</p></div><div><p className="text-[#77716A]">Arrival</p><p className="font-semibold">{trip.arrivalTime}</p></div><div><p className="text-[#77716A]">Duration</p><p className="font-semibold">{durationLabel}</p></div></div>{trip.bus.description && <p className="mt-4 text-sm leading-6 text-[#68645E]">{trip.bus.description}</p>}<p className="mt-3 text-sm"><span className="text-[#77716A]">Pickup:</span> <strong>{titleCasePlace(searchedPickup?.name ?? trip.route.pickupPoint ?? activeFromCity)}</strong></p><p className="mt-1 text-sm"><span className="text-[#77716A]">Drop:</span> <strong>{titleCasePlace(searchedDrop?.name ?? trip.route.dropPoint ?? activeToCity)}</strong></p></section>
      <section className={`p-4 sm:p-5 ${uiCard}`}><h2 className="font-serif text-xl font-bold text-[#242321]">Fare</h2><p className="mt-2 text-2xl font-extrabold text-brand-700">Starting from ₹{trip.baseFare}</p>{searchedPickup && searchedDrop && <div className="mt-3 rounded-2xl bg-[#FFF7ED] p-4 text-sm"><p className="font-semibold">{titleCasePlace(activeFromCity)} → {titleCasePlace(activeToCity)}</p>{searchedFare.isLoading ? <p className="mt-1 animate-pulse text-[#77716A]">Calculating fare…</p> : searchedFare.data ? <><p className="mt-1">₹{searchedFare.data.farePerSeat} per seat · {searchedFare.data.distanceKm} km</p>{requestedSeatCount > 1 && <p className="font-semibold">For {requestedSeatCount} seats: ₹{searchedFare.data.totalAmount}</p>}</> : searchedFare.isError ? <p className="mt-1 text-amber-800">{searchedFare.error.message}</p> : null}</div>}</section>
    </div>
    {timelineStops.length > 0 && <section className={`mb-5 p-5 ${uiCard}`}><h2 className="font-serif text-xl font-bold text-[#242321]">Route timeline</h2><ol className="mt-4 space-y-0">{timelineStops.map((point, index) => { const boarding = point.city.toLowerCase() === activeFromCity.toLowerCase(); const dropping = point.city.toLowerCase() === activeToCity.toLowerCase(); const stopTime = point.time || (index === 0 ? trip.departureTime : index === timelineStops.length - 1 ? trip.arrivalTime : null); const isOrigin = index === 0 || Number(point.distanceFromStartKm) === 0; return <li key={`${point.order}-${point.city}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-3 pb-4 last:pb-0"><div className="flex flex-col items-center"><span className={`mt-1 h-3 w-3 rounded-full ${boarding ? "bg-brand-600" : dropping ? "bg-orange-500" : "bg-[#D7D1C8]"}`} />{index < timelineStops.length - 1 && <span className="mt-1 w-px flex-1 bg-[#EAE5DD]" />}</div><div className="min-w-0 break-words"><p className="font-semibold">{titleCasePlace(point.city)} <span className="font-normal text-[#68645E]">· {titleCasePlace(point.name)}</span></p>{stopTime && <p className="text-xs text-[#77716A]">{stopTime} · {point.distanceFromStartKm} km from origin</p>}{boarding && <span className="mt-1 inline-block rounded-full bg-[#FFF4E8] px-2 py-1 text-xs font-semibold text-brand-800">Your boarding point</span>}{dropping && <span className="mt-1 ml-1 inline-block rounded-full bg-[#FFF4E8] px-2 py-1 text-xs font-semibold text-brand-800">Your drop point</span>}</div><p className="text-right text-sm font-semibold">{isOrigin ? "Start" : <>₹{point.fare} <span className="block text-[10px] font-normal text-[#77716A]">from origin</span></>}</p></li>; })}</ol></section>}
    {amenities.length > 0 && <section className={`mb-5 p-5 ${uiCard}`}><h2 className="font-serif text-xl font-bold text-[#242321]">Amenities</h2><ul className="mt-3 flex flex-wrap gap-2">{amenities.map((amenity) => <li key={amenity} className="inline-flex min-h-10 items-center rounded-full border border-[#EADFD1] bg-[#FBF8F3] px-3 text-sm font-medium text-[#514A43]">{amenity}</li>)}</ul></section>}
    {(trip.bus.cancellationPolicy || trip.bus.luggagePolicy || trip.bus.boardingInstructions) && <section className="mb-5 grid gap-3 sm:grid-cols-3">{trip.bus.cancellationPolicy && <article className={`p-4 ${uiCard}`}><h2 className="font-bold">Cancellation and refund</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-[#68645E]">{trip.bus.cancellationPolicy}</p></article>}{trip.bus.luggagePolicy && <article className={`p-4 ${uiCard}`}><h2 className="font-bold">Luggage policy</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-[#68645E]">{trip.bus.luggagePolicy}</p></article>}{trip.bus.boardingInstructions && <article className={`p-4 ${uiCard}`}><h2 className="font-bold">Boarding instructions</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-[#68645E]">{trip.bus.boardingInstructions}</p></article>}</section>}
    {trip.bus.supportPhone && <section className={`mb-5 p-5 ${uiCard}`}><h2 className="font-bold">Operator support</h2><p className="mt-1 text-sm text-[#68645E]">{trip.bus.operator}</p><a className="mt-2 inline-flex min-h-11 items-center font-semibold text-brand-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700" href={`tel:${trip.bus.supportPhone}`}>{trip.bus.supportPhone}</a></section>}
    {!userId ? <section id="seat-selection" className="rounded-2xl border border-red-200 bg-red-50 p-6"><h2 className="font-serif text-xl font-bold text-red-950">Please log in to select seats</h2><a href={`/api/auth/login?returnTo=${encodeURIComponent(`/trip/${tripId}?${detailsQuery.toString()}`)}`} className="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-800 underline underline-offset-2">Log in to continue</a></section> : <div id="seat-selection" className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      {availabilityError && <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 lg:col-span-2">{availabilityError}</p>}
      <div className="space-y-4">
        <section className={`p-4 sm:p-5 ${uiCard}`}><p className="mb-3 text-sm font-semibold text-[#514A43]">Seats free between stops</p><div className="grid grid-cols-2 gap-2">{availability.data?.stretches.map((stretch) => <button key={`${stretch.fromKm}-${stretch.toKm}`} type="button" onClick={() => chooseStretch(stretch)} className={`min-h-11 min-w-0 rounded-xl border px-2 py-2 text-left text-xs leading-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:px-3 sm:text-sm ${activeFromKm === stretch.fromKm && activeToKm === stretch.toKm ? "border-brand-600 bg-[#FFF4E8] text-brand-900" : "border-[#E5DED4] bg-white text-[#514A43]"}`}><span className="block break-words font-semibold">{titleCasePlace(stretch.from.city)} → {titleCasePlace(stretch.to.city)}</span><span className="text-xs">{stretch.freeSeatNumbers.length} free</span></button>)}</div>{availability.isError && <p className="mt-2 text-sm text-amber-800">Route availability is temporarily unavailable.</p>}</section>
        <SeatMap key={`${activeFromKm}-${activeToKm}`} tripId={tripId} fromKm={activeFromKm} toKm={activeToKm} onSeatSelect={handleSeatSelect} onSeatDeselect={handleSeatDeselect} onInspectSeat={setInspectedSeat} initialSelection={selectedSeats} />
        {inspectedSeat && <section className={`p-4 ${uiCard}`}><h3 className="font-semibold">Seat {inspectedSeat.seatNumber} route timeline</h3><div className="mt-3 space-y-2 text-sm">{(inspectedSeat.blockedSegments ?? []).map((segment, index) => { const next = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) > segment.toKm && Number(point.distanceFromStartKm) < activeToKm); return segment.kind === "HELD" ? <p key={index}>Temporarily held on {titleCasePlace(segment.fromName)} → {titleCasePlace(segment.toName)}.</p> : <p key={index}>Booked {titleCasePlace(segment.fromName)} → {titleCasePlace(segment.toName)}.{segment.toKm < activeToKm ? ` Free ${titleCasePlace(segment.toName)} → ${titleCasePlace(next?.name ?? activeToCity)}.` : ""}</p>; })}</div></section>}
      </div>
      <aside className={`hidden p-5 lg:sticky lg:top-6 lg:block ${uiCard}`}><p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">Your selection</p><h2 className="mt-2 font-serif text-xl font-bold text-[#242321]">{selectedSeats.length} seat{selectedSeats.length === 1 ? "" : "s"} selected</h2><div className="mt-4 flex flex-wrap gap-2">{selectedSeats.map((seatId) => { const seat = trip.seats.find((item) => item.seatTemplateId === seatId); return seat ? <span key={seatId} className="rounded-full bg-[#FFF4E8] px-3 py-2 text-sm font-semibold text-brand-900">{seat.seatNumber} · {seat.type === "SLEEPER" ? "Sleeper" : "Seater"}</span> : null; })}</div><p className="mt-4 text-xs text-[#77716A]">Total fare</p><p className="text-2xl font-bold text-brand-700">{selectionAmount === null ? `From ₹${trip.baseFare}` : `₹${selectionAmount}`}</p><button type="button" onClick={continueToBoarding} disabled={!selectedSeats.length} className={`mt-5 w-full ${uiPrimaryAction} disabled:cursor-not-allowed disabled:opacity-50`}>Continue <span aria-hidden="true">→</span></button></aside>
    </div>}
  </div><div className="sticky bottom-0 z-30 border-t border-[#EAE5DD] bg-white/95 px-3 py-3 shadow-[0_-8px_28px_rgba(80,55,30,0.10)] backdrop-blur lg:hidden" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}><div className="mx-auto flex max-w-6xl items-center justify-between gap-3"><div className="min-w-0 flex-1"><p className="truncate text-xs text-[#77716A]">{availableForStretch === 0 ? "Sold out for this stretch" : `${availableForStretch ?? "…"} seats available`}</p>{selectedSeats.length > 0 && <div className="mt-1 flex gap-1 overflow-x-auto">{selectedSeats.map((seatId) => { const seat = trip.seats.find((item) => item.seatTemplateId === seatId); return seat ? <span key={seatId} className="shrink-0 rounded-full bg-[#FFF4E8] px-2 py-1 text-xs font-semibold text-brand-900">{seat.seatNumber}</span> : null; })}</div>}<p className="mt-1 truncate font-bold text-brand-700">{selectionAmount === null ? `From ₹${trip.baseFare}` : `₹${selectionAmount}`}</p></div>{availableForStretch === 0 ? <span className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-[#EEEAE4] px-4 text-sm font-semibold text-[#77716A]">Sold out</span> : <button type="button" onClick={() => selectedSeats.length ? continueToBoarding() : document.getElementById("seat-selection")?.scrollIntoView({ behavior: "smooth", block: "start" })} disabled={seatStatus.isLoading && !selectedSeats.length} className={`${uiPrimaryAction} shrink-0 px-4 disabled:opacity-60`}>{selectedSeats.length ? "Continue" : "Select seats"} <span aria-hidden="true">→</span></button>}</div></div></main>;
}
