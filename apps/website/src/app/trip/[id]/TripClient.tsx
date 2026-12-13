"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { BookingJourneyDetailsResponseSchema, BookingPaymentStateSchema, CreateBookingResponseSchema, clearSeatCart, toggleSeat } from "@rajveer/shared";
import type { RootState } from "@rajveer/shared";
import type { SeatState } from "@/types/seat";
import { SeatMap } from "@/components/seats/SeatMap";
import { RazorpayCheckoutButton } from "@/components/RazorpayCheckoutButton";
import BookingJourneyInfo from "@/components/BookingJourneyInfo";
import { useSeatLock } from "@/hooks/useSeatLock";

interface TripData {
  id: string;
  bus: {
    operator: string;
    busNumber: string;
    description: string | null;
    ownerPhone: string | null;
    type: string;
    amenities: string[];
    hasWifi: boolean;
    hasChargingPoints: boolean;
    routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; time: string | null }>;
  };
  route: {
    source: string;
    destination: string;
    pickupPoint: string | null;
    dropPoint: string | null;
    pickupAddress: string | null;
    pickupMapsUrl: string | null;
    dropAddress: string | null;
    dropMapsUrl: string | null;
  };
  travelDate: string; // DD/MM/YYYY
  departureTime: string; // HH:mm
  arrivalTime: string; // HH:mm
  fare: number;
  baseFare: number;
  seats: Array<{
    id: string;
    seatNumber: string;
    status: string;
    seatTemplateId: string;
    deck?: "LOWER" | "UPPER";
    type?: "SEAT" | "SLEEPER";
    rowSpan?: number;
    colSpan?: number;
    xPosition?: number;
    yPosition?: number;
  }>;
  searchedFromKm: number;
  searchedToKm: number;
  searchedFromCity: string;
  searchedToCity: string;
}

interface TripClientProps {
  trip: TripData;
  userId: string | null;
  tripId: string;
}

export function TripClient({ trip, userId, tripId }: TripClientProps) {
  const dispatch = useDispatch();
  const selectedSeats = useSelector((state: RootState) => state.seatCart.tripId === tripId ? state.seatCart.seatTemplateIds : []);
  const [booking, setBooking] = useState<{
    bookingId: string;
    total: number;
    holdExpiresAt: string;
    seats: Array<{ seatNumber: string; seatType: string; baseFare: number; addOn: number; total: number }>;
  } | null>(null);
  const [bookingError, setBookingError] = useState("");
  const [bookingLoading, setBookingLoading] = useState(false);
  const [pickupId, setPickupId] = useState("");
  const [dropId, setDropId] = useState("");
  const [fareQuote, setFareQuote] = useState<{ distanceKm: number; farePerSeat: number; feeAmount: number; totalAmount: number } | null>(null);
  const [activeStretch, setActiveStretch] = useState<{ fromKm: number; toKm: number; fromCity: string; toCity: string } | null>(null);
  const [inspectedSeat, setInspectedSeat] = useState<SeatState | null>(null);
  const activeFromKm = activeStretch?.fromKm ?? trip.searchedFromKm;
  const activeToKm = activeStretch?.toKm ?? trip.searchedToKm;
  const activeFromCity = activeStretch?.fromCity ?? trip.searchedFromCity;
  const activeToCity = activeStretch?.toCity ?? trip.searchedToCity;
  const availability = useQuery({
    queryKey: ["trip-availability", tripId],
    queryFn: async () => { const response = await fetch(`/api/trips/${encodeURIComponent(tripId)}/availability`, { cache: "no-store" }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load route availability"); return body as { stretches: { from: { city: string; name: string }; to: { city: string; name: string }; fromKm: number; toKm: number; freeSeatNumbers: string[] }[] }; },
    refetchInterval: 20_000,
  });
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!booking?.holdExpiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [booking?.holdExpiresAt]);
  const bookingStatus = useQuery({
    queryKey: ["booking-payment-state", booking?.bookingId],
    queryFn: async () => {
      const response = await fetch(`/api/bookings/${encodeURIComponent(booking!.bookingId)}`, { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error("Could not check the payment status.");
      return BookingPaymentStateSchema.parse(body);
    },
    enabled: Boolean(booking?.bookingId),
    refetchInterval: (query) => query.state.data && query.state.data.status !== "PENDING" ? false : 1500,
    retry: 3,
  });
  const isConfirmed = Boolean(
    bookingStatus.data?.paymentStatus === "PAID" &&
    ["CONFIRMED", "BOARDED", "COMPLETED"].includes(bookingStatus.data.status)
  );
  const canPay = Boolean(
    bookingStatus.data?.status === "PENDING" &&
    bookingStatus.data.paymentStatus === "UNPAID" &&
    bookingStatus.data.holdExpiresAt &&
    Date.parse(bookingStatus.data.holdExpiresAt) > Date.now()
  );
  const holdExpiresAt = bookingStatus.data?.holdExpiresAt ?? booking?.holdExpiresAt;
  const holdSecondsRemaining = holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(holdExpiresAt) - now) / 1000)) : 0;
  const holdCountdown = `${Math.floor(holdSecondsRemaining / 60)}:${String(holdSecondsRemaining % 60).padStart(2, "0")}`;
  const paymentFailed = ["FAILED", "EXPIRED"].includes(bookingStatus.data?.status ?? "");
  const journeyDetails = useQuery({
    queryKey: ["booking-journey-details", booking?.bookingId],
    queryFn: async () => {
      const response = await fetch(`/api/bookings/journey-details?bookingId=${encodeURIComponent(booking!.bookingId)}`, { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error("Could not load operator details. View My Bookings to try again.");
      return BookingJourneyDetailsResponseSchema.parse(body).items[0] ?? null;
    },
    enabled: isConfirmed && Boolean(booking?.bookingId),
    retry: false,
  });
  const idempotencyKey = useRef<string | null>(null);
  const getIdempotencyKey = () => {
    if (!idempotencyKey.current) idempotencyKey.current = `booking-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return idempotencyKey.current;
  };
  const seatLock = useSeatLock(tripId, {
    cleanupOnUnmount: true,
    fromKm: activeFromKm,
    toKm: activeToKm,
    onExpired: () => setBookingError("Your seat hold expired. Select the seats again."),
  });

  useEffect(() => {
    setFareQuote(null);
    if (!pickupId || !dropId || selectedSeats.length === 0) return;
    const controller = new AbortController();
    fetch(`/api/trips/${encodeURIComponent(tripId)}/fare?pickupId=${encodeURIComponent(pickupId)}&dropId=${encodeURIComponent(dropId)}&seatCount=${selectedSeats.length}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not calculate fare");
        setFareQuote(body);
      }).catch((error) => { if (error.name !== "AbortError") setBookingError(error.message); });
    return () => controller.abort();
  }, [tripId, pickupId, dropId, selectedSeats.length]);

  const handleSeatSelect = (seatIds: string[]) => {
    seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId })));
  };

  const handleSeatDeselect = (seatIds: string[]) => {
    seatIds.forEach((seatTemplateId) => dispatch(toggleSeat({ tripId, seatTemplateId })));
  };

  const chooseStretch = (stretch: { from: { city: string }; to: { city: string }; fromKm: number; toKm: number }) => {
    setActiveStretch({ fromKm: stretch.fromKm, toKm: stretch.toKm, fromCity: stretch.from.city, toCity: stretch.to.city });
    setPickupId(trip.bus.routePoints.find((point) => point.type === "PICKUP" && point.city.toLowerCase() === stretch.from.city.toLowerCase())?.id ?? "");
    setDropId(trip.bus.routePoints.find((point) => point.type === "DROP" && point.city.toLowerCase() === stretch.to.city.toLowerCase())?.id ?? "");
    setInspectedSeat(null);
    dispatch(clearSeatCart());
    const url = new URL(window.location.href);
    url.searchParams.set("source", stretch.from.city);
    url.searchParams.set("destination", stretch.to.city);
    window.history.replaceState({}, "", url.toString());
  };

  const selectedPricing = selectedSeats.flatMap((seatId) => {
    const seat = trip.seats.find((item) => item.seatTemplateId === seatId);
    return seat ? [{
      seatNumber: seat.seatNumber,
      seatType: seat.type === "SLEEPER" ? "Sleeper" : "Seater",
      baseFare: 0,
      addOn: 0,
      total: 0,
    }] : [];
  });

  async function bookTicket() {
    setBookingLoading(true);
    setBookingError("");
    try {
      await seatLock.lockSeats(selectedSeats, pickupId, dropId);
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": getIdempotencyKey() },
        body: JSON.stringify({ tripId, seatTemplateIds: selectedSeats, pickupId, dropId }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : "Could not book these seats. Please try again.";
        setBookingError(message);
        return;
      }
      const data = CreateBookingResponseSchema.parse(body);
      setBooking({
        bookingId: data.bookingId,
        total: data.total,
        holdExpiresAt: data.holdExpiresAt,
        seats: selectedPricing,
      });
      dispatch(clearSeatCart());
    } catch (error) {
      setBookingError(error instanceof Error ? error.message : "Could not lock these seats.");
    } finally {
      setBookingLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <a href="/search" className="text-sm font-medium text-brand-700 hover:text-brand-900">← Back to available buses</a>
        <div className="mt-4 mb-8 rounded-2xl bg-gray-950 p-6 text-white shadow-lg sm:p-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">Choose your seat</p>
              <h1 className="mt-2 text-2xl font-bold sm:text-3xl">
                {trip.bus.operator} <span className="text-gray-400">·</span> {trip.bus.busNumber}
              </h1>
              <p className="mt-2 text-lg text-gray-200">{trip.route.source} <span className="text-orange-300">→</span> {trip.route.destination}</p>
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm text-gray-300">
              <span>{trip.travelDate}</span>
              <span>{trip.departureTime} - {trip.arrivalTime}</span>
              <span>Starting from ₹{trip.baseFare} per seat</span>
              <span>{trip.seats.length} seats</span>
            </div>
          </div>
          {trip.bus.description && (
            <p className="mt-5 max-w-3xl rounded-lg border border-gray-700 bg-gray-900 p-3 text-sm text-gray-300">
              {trip.bus.description}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2 text-sm text-gray-200">
            <span className="rounded-full bg-gray-800 px-3 py-1">{trip.bus.type.replace(/_/g, " ")}</span>
            {trip.bus.hasWifi && <span className="rounded-full bg-gray-800 px-3 py-1">Wi-Fi</span>}
            {trip.bus.hasChargingPoints && <span className="rounded-full bg-gray-800 px-3 py-1">Charging points</span>}
            {trip.bus.amenities.map((amenity) => <span key={amenity} className="rounded-full bg-gray-800 px-3 py-1">{amenity}</span>)}
          </div>
          {(trip.route.pickupPoint || trip.route.dropPoint || trip.route.pickupAddress || trip.route.dropAddress) && (
            <div className="mt-4 grid gap-3 border-t border-gray-700 pt-4 text-sm text-gray-200 sm:grid-cols-2">
              <div>
                <p className="font-semibold">Boarding · {trip.route.pickupPoint || trip.route.source}</p>
                {trip.route.pickupAddress && <p className="mt-1 text-gray-300">{trip.route.pickupAddress}</p>}
                {trip.route.pickupMapsUrl && <a className="mt-1 inline-block text-orange-300 underline" href={trip.route.pickupMapsUrl} target="_blank" rel="noopener noreferrer">Open pickup in Google Maps</a>}
              </div>
              <div>
                <p className="font-semibold">Drop · {trip.route.dropPoint || trip.route.destination}</p>
                {trip.route.dropAddress && <p className="mt-1 text-gray-300">{trip.route.dropAddress}</p>}
                {trip.route.dropMapsUrl && <a className="mt-1 inline-block text-orange-300 underline" href={trip.route.dropMapsUrl} target="_blank" rel="noopener noreferrer">Open drop in Google Maps</a>}
              </div>
            </div>
          )}
        </div>

        {/* Seat Selection */}
        {!userId ? (
          <div className="bg-red-50 border border-red-200 rounded-lg p-6">
            <h2 className="text-xl font-bold mb-4">
              Please log in to select seats
            </h2>
            <p className="mb-4">
              You need to be logged in to book seats. Please{" "}
              <a
                href={"/api/auth/login?returnTo=/trip/" + tripId}
                className="text-brand-600 hover:text-purple-600 underline"
              >
                log in
              </a>{" "}
              to continue.
            </p>
          </div>
        ) : booking ? (
          <div className="rounded-2xl border border-green-200 bg-green-50 p-6 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-green-700">Seats held</p>
            <h2 className="mt-2 text-2xl font-bold text-green-950">{isConfirmed ? "Booking confirmed" : paymentFailed ? `Payment ${bookingStatus.data?.status.toLowerCase()}` : "Complete payment to confirm"}</h2>
            <p className="mt-2 text-sm text-green-900">Your seats are reserved temporarily. The ticket is issued only after Razorpay confirms payment.</p>
            {!isConfirmed && <p className="mt-1 text-sm font-semibold text-amber-800">{holdSecondsRemaining > 0 ? `Seat hold expires in ${holdCountdown}.` : "Seat hold expired. No ticket was issued."}</p>}
            <div className="mt-5 grid gap-3 rounded-xl border border-green-200 bg-white p-4 text-sm sm:grid-cols-2">
              {isConfirmed && bookingStatus.data?.bookingCode && <div><span className="text-gray-500">Booking ID</span><p className="font-semibold text-gray-950">{bookingStatus.data.bookingCode}</p></div>}
              <div><span className="text-gray-500">Seats</span><p className="font-semibold text-gray-950">{booking.seats.map((seat) => seat.seatNumber).join(", ")}</p></div>
              <div><span className="text-gray-500">Total fare</span><p className="font-semibold text-gray-950">₹{booking.total}</p></div>
            </div>
            {bookingStatus.isError && <p className="mt-3 text-sm text-amber-800">Payment verification is still processing. We are checking the booking status.</p>}
            {paymentComplete && !isConfirmed && <p className="mt-3 text-sm text-amber-800">Payment received. Waiting for server confirmation…</p>}
            {isConfirmed ? (
              <>
                <a href={`/ticket/${encodeURIComponent(booking.bookingId)}`} className="mt-5 inline-flex w-full justify-center rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700">Payment confirmed · View ticket</a>
                {journeyDetails.isLoading && <p className="mt-3 text-sm text-gray-600">Loading operator contacts and trip updates…</p>}
                {journeyDetails.isError && <p className="mt-3 text-sm text-red-700">{journeyDetails.error.message}</p>}
                {journeyDetails.data && <BookingJourneyInfo details={journeyDetails.data} />}
              </>
            ) : !isConfirmed && canPay && !paymentFailed ? (
              <RazorpayCheckoutButton
                bookingId={booking.bookingId}
                idempotencyKey={getIdempotencyKey()}
                onSuccess={() => { setBookingError(""); setPaymentComplete(true); }}
                onError={setBookingError}
              />
            ) : null}
            {bookingError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{bookingError}</p>}
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="space-y-4">
              <section className="rounded-xl border bg-white p-4"><p className="mb-3 text-sm font-semibold">Seats free between stops</p><div className="flex gap-2 overflow-x-auto pb-1">{availability.data?.stretches.map((stretch) => <button key={`${stretch.fromKm}-${stretch.toKm}`} type="button" onClick={() => chooseStretch(stretch)} className={`min-w-40 rounded-lg border p-3 text-left text-sm ${activeFromKm === stretch.fromKm && activeToKm === stretch.toKm ? "border-brand-500 bg-brand-50" : "border-gray-200"}`}><span className="block font-semibold">{stretch.from.city} → {stretch.to.city}</span><span className="text-gray-600">{stretch.freeSeatNumbers.length} free</span></button>)}</div>{availability.isError && <p className="mt-2 text-sm text-amber-700">Route availability is temporarily unavailable.</p>}</section>
              <p className="text-sm text-gray-600">Showing seats for {activeFromCity} → {activeToCity}</p>
              <SeatMap
                key={`${activeFromKm}-${activeToKm}`}
                tripId={tripId}
                fromKm={activeFromKm}
                toKm={activeToKm}
                onSeatSelect={handleSeatSelect}
                onSeatDeselect={handleSeatDeselect}
                onInspectSeat={setInspectedSeat}
                initialSelection={selectedSeats}
              />
              {inspectedSeat && <section className="rounded-xl border bg-white p-4 shadow-sm"><div className="flex items-start justify-between"><h3 className="font-semibold">Seat {inspectedSeat.seatNumber} route timeline</h3><button type="button" aria-label="Close seat details" onClick={() => setInspectedSeat(null)}>×</button></div><div className="mt-3 space-y-2 text-sm">{(inspectedSeat.blockedSegments ?? []).map((segment, index) => { const next = trip.bus.routePoints.find((point) => Number(point.distanceFromStartKm) > segment.toKm && Number(point.distanceFromStartKm) < activeToKm); return segment.kind === "HELD" ? <p key={index}>Temporarily held on {segment.fromName} → {segment.toName}.</p> : <p key={index}>Booked {segment.fromName} → {segment.toName}.{segment.toKm < activeToKm ? ` Free ${segment.toName} → ${next?.name ?? activeToCity}.` : ""}</p>; })}</div>{(inspectedSeat.blockedSegments ?? []).flatMap((segment, index) => { if (segment.kind !== "BOOKED") return []; const actions = []; if (segment.fromKm <= activeFromKm && segment.toKm > activeFromKm && segment.toKm < activeToKm) { const point = trip.bus.routePoints.find((item) => Number(item.distanceFromStartKm) === segment.toKm); if (point) actions.push({ label: `Choose ${point.city} as your pickup`, from: point.city, to: activeToCity, fromKm: segment.toKm, toKm: activeToKm }); } if (segment.fromKm > activeFromKm && segment.fromKm < activeToKm) { const point = trip.bus.routePoints.find((item) => Number(item.distanceFromStartKm) === segment.fromKm); if (point) actions.push({ label: `Choose ${point.city} as your drop`, from: activeFromCity, to: point.city, fromKm: activeFromKm, toKm: segment.fromKm }); } return actions.map((action, actionIndex) => <button key={`${index}-${actionIndex}`} type="button" onClick={() => chooseStretch({ from: { city: action.from }, to: { city: action.to }, fromKm: action.fromKm, toKm: action.toKm })} className="mt-3 mr-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white">{action.label}</button>); })}</section>}
            </div>

            {selectedSeats.length > 0 && (
              <aside className="sticky top-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Your selection</p>
                <h2 className="mt-2 text-xl font-bold text-gray-950">{selectedSeats.length} seat{selectedSeats.length > 1 ? "s" : ""}</h2>
                <div className="mt-4 grid gap-3">
                  <label className="text-sm font-medium">Pickup point<select className="mt-1 w-full rounded-lg border p-2" value={pickupId} onChange={(event) => setPickupId(event.target.value)}><option value="">Choose pickup</option>{trip.bus.routePoints.filter((p) => p.type === "PICKUP").map((p) => <option key={p.id} value={p.id}>{p.name} · {p.city}{p.time ? ` · ${p.time}` : ""}</option>)}</select></label>
                  <label className="text-sm font-medium">Drop point<select className="mt-1 w-full rounded-lg border p-2" value={dropId} onChange={(event) => setDropId(event.target.value)}><option value="">Choose drop</option>{trip.bus.routePoints.filter((p) => p.type === "DROP").map((p) => <option key={p.id} value={p.id} disabled={Boolean(pickupId) && Number(p.distanceFromStartKm) <= Number(trip.bus.routePoints.find((point) => point.id === pickupId)?.distanceFromStartKm)}>{p.name} · {p.city}{p.time ? ` · ${p.time}` : ""}</option>)}</select></label>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                      {selectedSeats.map((seatId) => {
                        const seat = trip.seats.find(
                          (s) => s.seatTemplateId === seatId
                        );
                        if (!seat) return null;
                        return (
                          <span
                            key={seatId}
                            className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800"
                          >
                            {seat.seatNumber}
                          </span>
                        );
                      })}
                </div>
                <div className="mt-5 border-t pt-4">
                  <div className="space-y-2 text-sm text-gray-600">
                    {selectedPricing.map((line) => (
                      <div key={line.seatNumber} className="flex items-center justify-between gap-2">
                        <span>{line.seatNumber} · {line.seatType}</span>
                      </div>
                    ))}
                  </div>
                  {fareQuote && <div className="mt-2 space-y-1 text-sm"><p>Distance: {fareQuote.distanceKm} km · ₹{fareQuote.farePerSeat} per seat</p><p>Fees: ₹{fareQuote.feeAmount}</p><div className="flex justify-between font-bold"><span>Total</span><span className="text-xl text-brand-700">₹{fareQuote.totalAmount}</span></div></div>}
                  <button onClick={bookTicket} disabled={bookingLoading || !pickupId || !dropId || !fareQuote} className="mt-5 w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">{bookingLoading ? "Holding seats..." : "Continue to payment"}</button>
                  {bookingError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{bookingError}</p>}
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
