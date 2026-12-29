"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDispatch } from "react-redux";
import { clearSeatCart, formatSeatLockCountdown, SEAT_LOCK_MINUTES, SEAT_PAYMENT_EXTENSION_MINUTES } from "@rajveer/shared";
import { CreateBookingResponseSchema } from "@rajveer/shared";
import { RazorpayCheckoutButton } from "@/components/RazorpayCheckoutButton";
import { bookingPhoneVerificationHref, clearBookingProgress, saveBookingProgress } from "@/lib/bookingProgress";
import { BusPhotoFrame } from "@/components/BusPhotoFrame";
import { BookingStepIndicator } from "@/components/BookingStepIndicator";
import { uiCard, uiPrimaryAction } from "@/lib/uiTheme";
import type { BusImage } from "@rajveer/shared";

type StopPoint = { id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; time: string | null };
type TripFlowData = {
  id: string; departureTime: string; arrivalTime: string; travelDate: string; fare: string | number;
  bus: { operator: string; busNumber: string; routePoints: StopPoint[]; imageGallery?: BusImage[] };
  route: { source: string; destination: string };
  seats: Array<{ id: string; seatNumber: string; seatTemplateId: string; type?: "SEAT" | "SLEEPER" }>;
};
type FareQuote = { distanceKm: number; totalAmount: number; feeAmount: number; priceLines: Array<{ seatType: string; baseFare: number; addOn: number; total: number }> };
type Passenger = { seatNumber: string; name: string; phone: string; gender: "MALE" | "FEMALE" | "OTHER"; hasDisability: boolean; disabilityType?: "MOBILITY" | "VISUAL" | "HEARING" | "OTHER"; disabilityNotes?: string };

function useTripFlowData(tripId: string) {
  const [data, setData] = useState<TripFlowData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/trips/${encodeURIComponent(tripId)}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load this trip.");
      setData(body);
    }).catch((reason) => { if (reason.name !== "AbortError") setError(reason.message || "Could not load this trip."); });
    return () => controller.abort();
  }, [tripId]);
  return { data, error };
}

function flowHeader(trip: TripFlowData, current: "Stops" | "Passengers", seats: Array<{ seatNumber: string; type?: string }>) {
  return <>
    <BookingStepIndicator current={current} />
    <header className={`flex min-w-0 items-center gap-3 p-4 sm:p-5 ${uiCard}`}>
      <BusPhotoFrame url={trip.bus.imageGallery?.[0]?.url} alt={`${trip.bus.operator} ${trip.bus.busNumber}`} width={120} aspect="square" className="w-16 shrink-0" />
      <div className="min-w-0"><p className="truncate font-semibold text-[#242321]">{trip.bus.operator} · {trip.bus.busNumber}</p><p className="break-words text-sm text-[#68645E]">{trip.route.source} → {trip.route.destination}</p><p className="mt-1 text-xs text-[#77716A]">{new Date(trip.departureTime).toLocaleString()}</p><p className="mt-1 break-words text-xs text-[#514A43]">Seats: {seats.map((seat) => `${seat.seatNumber} (${seat.type === "SLEEPER" ? "Sleeper" : "Seater"})`).join(", ")}</p></div>
    </header>
  </>;
}

export function BoardingStep({ tripId, seatIds }: { tripId: string; seatIds: string[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: trip, error: loadError } = useTripFlowData(tripId);
  const [pickupId, setPickupId] = useState("");
  const [dropId, setDropId] = useState("");
  const [fare, setFare] = useState<FareQuote | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const points = useMemo(() => [...(trip?.bus.routePoints ?? [])].sort((a, b) => a.distanceFromStartKm - b.distanceFromStartKm || a.name.localeCompare(b.name)), [trip]);
  const pickups = points.filter((point) => point.type === "PICKUP" && point.distanceFromStartKm < Math.max(...points.map((item) => item.distanceFromStartKm)));
  const drops = points.filter((point) => point.type === "DROP");
  const selectedSeats = (trip?.seats ?? []).filter((seat) => seatIds.includes(seat.seatTemplateId)).sort((a, b) => seatIds.indexOf(a.seatTemplateId) - seatIds.indexOf(b.seatTemplateId));
  const searchedFrom = searchParams.get("from") ?? searchParams.get("source");
  const searchedTo = searchParams.get("to") ?? searchParams.get("destination");

  useEffect(() => {
    if (!pickups.length || !drops.length) return;
    setPickupId((current) => pickups.some((point) => point.id === current) ? current : pickups.find((point) => point.city.toLowerCase() === searchedFrom?.toLowerCase())?.id ?? pickups[0].id);
    setDropId((current) => drops.some((point) => point.id === current) ? current : drops.find((point) => point.city.toLowerCase() === searchedTo?.toLowerCase())?.id ?? drops[drops.length - 1].id);
  }, [trip?.id, pickups.length, drops.length, searchedFrom, searchedTo]);

  const pickup = pickups.find((point) => point.id === pickupId);
  const drop = drops.find((point) => point.id === dropId);
  const validDrops = drops.filter((point) => Boolean(pickup) && point.distanceFromStartKm > (pickup?.distanceFromStartKm ?? Infinity));
  useEffect(() => {
    if (!pickupId || !validDrops.length) { setFare(null); return; }
    if (!validDrops.some((point) => point.id === dropId)) setDropId(validDrops[validDrops.length - 1].id);
  }, [pickupId, dropId, validDrops.map((point) => point.id).join("|")]);
  useEffect(() => {
    if (!pickupId || !dropId || !selectedSeats.length) { setFare(null); return; }
    const controller = new AbortController();
    const query = new URLSearchParams({ pickupId, dropId, seatCount: String(selectedSeats.length), seatTemplateIds: seatIds.join(",") });
    fetch(`/api/trips/${encodeURIComponent(tripId)}/fare?${query}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not calculate fare.");
      setFare(body);
    }).catch((reason) => { if (reason.name !== "AbortError") setError(reason.message || "Could not calculate fare."); });
    return () => controller.abort();
  }, [tripId, pickupId, dropId, seatIds.join("|"), selectedSeats.length]);

  async function continueToPassengers() {
    if (!pickup || !validDrops.some((point) => point.id === dropId) || !selectedSeats.length) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/seats/lock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tripId, seatTemplateIds: seatIds, pickupId, dropId }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body?.error || "A selected seat is no longer available for this stretch.";
        setError(message);
        if (response.status === 409) { const params = new URLSearchParams(searchParams.toString()); params.set("availabilityError", message); router.push(`/trip/${encodeURIComponent(tripId)}?${params.toString()}`); }
        return;
      }
      const query = new URLSearchParams(searchParams.toString());
      query.set("seats", seatIds.join(","));
      query.set("pickupId", pickupId);
      query.set("dropId", dropId);
      if (pickup) query.set("source", pickup.city);
      if (drop) query.set("destination", drop.city);
      router.push(`/trip/${encodeURIComponent(tripId)}/passengers?${query.toString()}`);
    } catch { setError("Could not hold the selected seats. Please retry."); }
    finally { setBusy(false); }
  }

  if (loadError) return <FlowFrame><p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-800">{loadError}</p></FlowFrame>;
  if (!trip) return <FlowFrame><div aria-label="Loading trip" className="h-32 animate-pulse rounded-2xl border border-[#EAE5DD] bg-white" /></FlowFrame>;
  return <FlowFrame>{flowHeader(trip, "Stops", selectedSeats)}
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={`p-4 sm:p-5 ${uiCard}`} aria-labelledby="pickup-heading">
        <h1 id="pickup-heading" className="font-serif text-xl font-bold text-[#242321]">Choose your boarding point</h1>
        <div className="mt-3 grid gap-2">{pickups.map((point) => { const selected = pickupId === point.id; return <button key={point.id} type="button" aria-pressed={selected} onClick={() => setPickupId(point.id)} className={`min-h-11 rounded-2xl border p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${selected ? "border-brand-600 bg-[#FFF7ED]" : "border-[#EAE5DD] bg-white"}`}><span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block break-words font-semibold text-[#242321]">{point.city} · {point.name}</span>{point.time && <span className="mt-1 block text-sm text-[#68645E]">{point.time}</span>}{point.address && <span className="mt-1 block break-words text-sm text-[#77716A]">{point.address}</span>}</span><span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm ${selected ? "border-brand-600 bg-brand-600 text-white" : "border-[#D7D1C8] text-transparent"}`}>✓</span></span></button>; })}</div>
      </section>
      <section className={`p-4 sm:p-5 ${uiCard}`} aria-labelledby="drop-heading">
        <h2 id="drop-heading" className="font-serif text-xl font-bold text-[#242321]">Choose your dropping point</h2>
        <div className="mt-3 grid gap-2">{validDrops.map((point) => { const selected = dropId === point.id; return <button key={point.id} type="button" aria-pressed={selected} onClick={() => setDropId(point.id)} className={`min-h-11 rounded-2xl border p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${selected ? "border-brand-600 bg-[#FFF7ED]" : "border-[#EAE5DD] bg-white"}`}><span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block break-words font-semibold text-[#242321]">{point.city} · {point.name}</span>{point.time && <span className="mt-1 block text-sm text-[#68645E]">{point.time}</span>}{point.address && <span className="mt-1 block break-words text-sm text-[#77716A]">{point.address}</span>}</span><span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-sm ${selected ? "border-brand-600 bg-brand-600 text-white" : "border-[#D7D1C8] text-transparent"}`}>✓</span></span></button>; })}</div>
      </section>
    </div>
    {points.length > 0 && <section className={`p-4 sm:p-5 ${uiCard}`} aria-labelledby="route-timeline-heading"><h2 id="route-timeline-heading" className="font-serif text-xl font-bold text-[#242321]">Route stops</h2><ol className="mt-4">{points.map((point, index) => { const boarding = point.id === pickupId; const dropping = point.id === dropId; return <li key={point.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0"><span className="flex flex-col items-center"><span className={`mt-1 h-3 w-3 rounded-full ${boarding || dropping ? "bg-brand-600" : "bg-[#D7D1C8]"}`} />{index < points.length - 1 && <span className="mt-1 w-px flex-1 bg-[#EAE5DD]" />}</span><span className="min-w-0 break-words"><span className="font-semibold text-[#242321]">{point.city} · {point.name}</span>{point.time && <span className="ml-2 text-sm text-[#68645E]">{point.time}</span>}{point.address && <span className="mt-1 block text-sm text-[#77716A]">{point.address}</span>}{boarding && <span className="mt-1 inline-flex rounded-full bg-[#FFF4E8] px-2.5 py-1 text-xs font-semibold text-brand-800">Boarding</span>}{dropping && <span className="mt-1 inline-flex rounded-full bg-[#FFF4E8] px-2.5 py-1 text-xs font-semibold text-brand-800">Dropping</span>}</span></li>; })}</ol></section>}
    {fare && <section className={`p-4 text-sm sm:p-5 ${uiCard}`} aria-label="Fare summary"><p>Distance: {fare.distanceKm} km</p>{fare.priceLines.map((line, index) => <p key={index} className="mt-1">{selectedSeats[index]?.seatNumber} · {line.seatType === "SLEEPER" ? "Sleeper" : "Seater"}: ₹{line.baseFare}{line.addOn ? ` + ₹${line.addOn} add-on` : ""}</p>)}<p className="mt-2 text-xl font-bold text-brand-700">Total: ₹{fare.totalAmount}</p></section>}
    <p className="text-sm text-[#68645E]">After you continue, seats are held for {SEAT_LOCK_MINUTES} minutes while you enter passenger details. Submitting them adds {SEAT_PAYMENT_EXTENSION_MINUTES} minutes once for payment.</p>
    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <button type="button" disabled={!fare || busy || !validDrops.some((point) => point.id === dropId)} onClick={() => void continueToPassengers()} className={`${uiPrimaryAction} w-full sm:w-auto disabled:opacity-50`}>{busy ? "Checking seats…" : "Continue to passenger details"} <span aria-hidden="true">→</span></button>
  </FlowFrame>;
}

export function PassengerDetailsStep({ tripId, seatIds, pickupId, dropId, accountEmail }: { tripId: string; seatIds: string[]; pickupId: string; dropId: string; accountEmail: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useDispatch();
  const { data: trip, error: loadError } = useTripFlowData(tripId);
  const [passengers, setPassengers] = useState<Passenger[]>([]);
  const [contactEmail, setContactEmail] = useState(accountEmail);
  const [fare, setFare] = useState<FareQuote | null>(null);
  const [booking, setBooking] = useState<{ bookingId: string; total: number; holdExpiresAt: string } | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);
  const [holdSecondsRemaining, setHoldSecondsRemaining] = useState(0);
  const [checkoutInProgress, setCheckoutInProgress] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const idempotencyKey = useRef(`booking-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  const paymentSucceeded = useRef(false);
  const selectedSeats = (trip?.seats ?? []).filter((seat) => seatIds.includes(seat.seatTemplateId)).sort((a, b) => seatIds.indexOf(a.seatTemplateId) - seatIds.indexOf(b.seatTemplateId));
  const pickup = trip?.bus.routePoints.find((point) => point.id === pickupId);
  const drop = trip?.bus.routePoints.find((point) => point.id === dropId);
  const queryString = searchParams.toString();

  function returnToSeatSelection(message: string) {
    const params = new URLSearchParams(queryString);
    params.set("availabilityError", message);
    router.replace(`/trip/${encodeURIComponent(tripId)}?${params.toString()}`);
  }

  useEffect(() => {
    if (!trip || booking) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ tripId, seatTemplateIds: seatIds.join(",") });
    fetch(`/api/seats/lock?${query}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) {
        if (response.status === 409) returnToSeatSelection(body.error || "Your seat hold expired. Select the seats again.");
        else setError(body.error || "Could not check your seat hold.");
        return;
      }
      setHoldExpiresAt(body.expiresAt);
    }).catch((reason) => { if (reason.name !== "AbortError") setError("Could not check your seat hold."); });
    return () => controller.abort();
  }, [trip?.id, tripId, seatIds.join("|"), Boolean(booking), queryString]);

  useEffect(() => {
    if (!holdExpiresAt) return;
    let timer: number | undefined;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((Date.parse(holdExpiresAt) - Date.now()) / 1000));
      setHoldSecondsRemaining(remaining);
      if (!remaining) {
        if (timer !== undefined) window.clearInterval(timer);
        const message = "Your seat hold expired. Select the seats again.";
        setError(message);
        if (!checkoutInProgress) returnToSeatSelection(message);
      }
    };
    timer = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(timer);
  }, [holdExpiresAt, checkoutInProgress, queryString]);

  useEffect(() => {
    if (!selectedSeats.length) return;
    setPassengers(selectedSeats.map((seat) => ({ seatNumber: seat.seatNumber, name: "", phone: "", gender: "OTHER", hasDisability: false })));
  }, [selectedSeats.map((seat) => seat.seatTemplateId).join("|")]);
  useEffect(() => {
    if (!pickupId || !dropId || !selectedSeats.length) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ pickupId, dropId, seatCount: String(selectedSeats.length), seatTemplateIds: seatIds.join(",") });
    fetch(`/api/trips/${encodeURIComponent(tripId)}/fare?${query}`, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not calculate fare.");
      setFare(body);
    }).catch((reason) => { if (reason.name !== "AbortError") setError(reason.message || "Could not calculate fare."); });
    return () => controller.abort();
  }, [tripId, pickupId, dropId, seatIds.join("|"), selectedSeats.length]);

  const updatePassenger = (index: number, changes: Partial<Passenger>) => setPassengers((current) => current.map((passenger, i) => i === index ? { ...passenger, ...changes } : passenger));
  async function submitBooking(event: React.FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const response = await fetch("/api/bookings", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.current }, body: JSON.stringify({ tripId, seatTemplateIds: seatIds, pickupId, dropId, passengers, ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}) }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body?.error || "Could not create your booking.";
        if (response.status === 403 && body?.code === "PHONE_NOT_VERIFIED") {
          const returnParams = new URLSearchParams(queryString);
          returnParams.set("bookingSeats", seatIds.join(","));
          saveBookingProgress({ tripId, seatTemplateIds: seatIds, source: searchParams.get("source") ?? "", destination: searchParams.get("destination") ?? "", date: searchParams.get("date") ?? "", pickupId, dropId });
          router.replace(bookingPhoneVerificationHref(`/trip/${encodeURIComponent(tripId)}?${returnParams.toString()}`));
          return;
        }
        if (response.status === 409) { const params = new URLSearchParams(searchParams.toString()); params.set("availabilityError", message); router.push(`/trip/${encodeURIComponent(tripId)}?${params.toString()}`); }
        throw new Error(message);
      }
      const result = CreateBookingResponseSchema.parse(body);
      setHoldExpiresAt(result.holdExpiresAt);
      setHoldSecondsRemaining(Math.max(0, Math.ceil((Date.parse(result.holdExpiresAt) - Date.now()) / 1000)));
      setBooking({ bookingId: result.bookingId, total: result.total, holdExpiresAt: result.holdExpiresAt });
      clearBookingProgress();
      dispatch(clearSeatCart());
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create your booking."); }
    finally { setBusy(false); }
  }

  if (loadError) return <FlowFrame>{<p className="rounded-lg bg-red-50 p-4 text-red-700">{loadError}</p>}</FlowFrame>;
  if (!trip) return <FlowFrame>{<p className="rounded-lg bg-white p-4">Loading trip…</p>}</FlowFrame>;
  if (booking) return <FlowFrame><section className="rounded-2xl border border-green-200 bg-green-50 p-5"><div className="mb-3 flex items-center gap-3"><BusPhotoFrame url={trip.bus.imageGallery?.[0]?.url} alt={`${trip.bus.operator} ${trip.bus.busNumber}`} width={120} aspect="square" className="w-16 shrink-0" /><p className="min-w-0 text-sm font-semibold text-gray-800">{trip.bus.operator} · {trip.bus.busNumber}<span className="block truncate text-xs font-normal text-gray-600">{trip.route.source} → {trip.route.destination}</span></p></div><h1 className="text-2xl font-bold text-green-950">Passenger details saved</h1><p className="mt-2">Total: ₹{booking.total}. Complete secure payment to confirm your tickets.</p><p aria-live="polite" className="mt-3 text-sm font-semibold text-amber-900">{holdSecondsRemaining > 0 ? `Seat hold expires in ${formatSeatLockCountdown(holdSecondsRemaining)}.` : "Your seat hold expired. Select the seats again."}</p>{(holdSecondsRemaining > 0 || checkoutInProgress) && <RazorpayCheckoutButton bookingId={booking.bookingId} idempotencyKey={idempotencyKey.current} onSuccess={() => { paymentSucceeded.current = true; router.push(`/ticket/${encodeURIComponent(booking.bookingId)}`); }} onError={setError} onBusyChange={(active) => { setCheckoutInProgress(active); if (!active && !paymentSucceeded.current && Date.parse(booking.holdExpiresAt) <= Date.now()) returnToSeatSelection("Your seat hold expired. Select the seats again."); }} />}{error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}</section></FlowFrame>;

  return <FlowFrame>{flowHeader(trip, "Passenger details", selectedSeats)}<form onSubmit={(event) => void submitBooking(event)} className="space-y-4">
    {passengers.map((passenger, index) => <section key={passenger.seatNumber} className="space-y-3 rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Seat {passenger.seatNumber} · {selectedSeats[index]?.type === "SLEEPER" ? "Sleeper" : "Seater"}</h2><label className="block text-sm font-medium">Full name<input required minLength={2} maxLength={120} value={passenger.name} onChange={(event) => updatePassenger(index, { name: event.target.value })} className="mt-1 min-h-12 w-full rounded-lg border p-3" /></label><label className="block text-sm font-medium">Phone number<input required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={passenger.phone} onChange={(event) => updatePassenger(index, { phone: event.target.value.replace(/\D/g, "").slice(0, 10) })} className="mt-1 min-h-12 w-full rounded-lg border p-3" placeholder="10-digit mobile number" /></label><label className="block text-sm font-medium">Gender<select required value={passenger.gender} onChange={(event) => updatePassenger(index, { gender: event.target.value as Passenger["gender"] })} className="mt-1 min-h-12 w-full rounded-lg border p-3"><option value="MALE">Male</option><option value="FEMALE">Female</option><option value="OTHER">Other</option></select></label><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={passenger.hasDisability} onChange={(event) => updatePassenger(index, { hasDisability: event.target.checked, ...(event.target.checked ? {} : { disabilityType: undefined, disabilityNotes: undefined }) })} />Person with disability</label>{passenger.hasDisability && <div className="space-y-3"><label className="block text-sm font-medium">Disability type<select value={passenger.disabilityType ?? "OTHER"} onChange={(event) => updatePassenger(index, { disabilityType: event.target.value as Passenger["disabilityType"] })} className="mt-1 min-h-12 w-full rounded-lg border p-3"><option value="MOBILITY">Mobility</option><option value="VISUAL">Visual</option><option value="HEARING">Hearing</option><option value="OTHER">Other</option></select></label><label className="block text-sm font-medium">Optional notes<textarea maxLength={500} value={passenger.disabilityNotes ?? ""} onChange={(event) => updatePassenger(index, { disabilityNotes: event.target.value })} className="mt-1 min-h-20 w-full rounded-lg border p-3" /></label></div>}</section>)}
    <label className="block rounded-2xl border bg-white p-5 text-sm font-medium">Contact email (optional)<input type="email" maxLength={254} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} className="mt-1 min-h-12 w-full rounded-lg border p-3" /></label>
    <section className="rounded-2xl border bg-white p-5"><h2 className="text-lg font-bold">Final summary</h2><p className="mt-2">Seats: {selectedSeats.map((seat) => seat.seatNumber).join(", ")}</p><p>{pickup?.city} → {drop?.city}</p>{fare && <><p className="mt-2">Distance: {fare.distanceKm} km</p><p className="font-bold">Total: ₹{fare.totalAmount}</p></>}</section>
    {holdExpiresAt && <p aria-live="polite" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">{holdSecondsRemaining > 0 ? `Seat hold expires in ${formatSeatLockCountdown(holdSecondsRemaining)}.` : "Your seat hold expired. Select the seats again."}</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button type="submit" disabled={busy || !fare || passengers.length !== selectedSeats.length || holdSecondsRemaining <= 0} className="w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Saving passenger details…" : "Continue to payment"}</button>
  </form></FlowFrame>;
}

function FlowFrame({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen bg-gray-50"><div className="mx-auto grid max-w-3xl gap-5 px-4 py-6 sm:px-6 sm:py-8">{children}</div></main>;
}
