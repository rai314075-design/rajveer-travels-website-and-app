"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Trip = {
  id: string;
  departureTime: string;
  arrivalTime: string;
  bus: { busNumber: string; totalSeats?: number };
  route: { source: string; destination: string; pickupPoint: string | null; dropPoint: string | null };
  bookedSeats: number;
  totalSeats: number;
};
type Booking = {
  bookingId: string;
  ticketCode: string;
  passengerName: string;
  phone: string | null;
  seats: { seatNumber: string; seatType?: string; amount?: number }[];
  amountPaid: number;
  status: string;
  boardedAt: string | null;
  boardingStatus: string;
};
type ScanResult = {
  valid: boolean;
  reason?: string;
  bookingId?: string;
  customerName?: string;
  phone?: string | null;
  busNumber?: string;
  route?: { source: string; destination: string };
  travelDate?: string;
  departureTime?: string;
  seats?: string[];
  boardedSeatNumbers?: string[];
  remainingSeatNumbers?: string[];
  seatTypes?: { seatNumber: string; type: string }[];
  amountPaid?: number;
  paymentStatus?: string;
  boardedAt?: string;
  pickup?: { distanceFromStartKm?: number };
};

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function ConductorDashboard() {
  const [date, setDate] = useState(localDate());
  const [trips, setTrips] = useState<Trip[]>([]);
  const [expectedPassengers, setExpectedPassengers] = useState(0);
  const [assignedTripCount, setAssignedTripCount] = useState(0);
  const [selectedTrip, setSelectedTrip] = useState("");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [search, setSearch] = useState("");
  const [manualToken, setManualToken] = useState("");
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scannerEnabled, setScannerEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const scanLock = useRef(false);

  useEffect(() => {
    let active = true;
    setError("");
    fetch(`/api/conductor/dashboard?date=${encodeURIComponent(date)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load trips.");
        if (!active) return;
        setTrips(data.trips);
        setExpectedPassengers(data.expectedPassengers);
        setSelectedTrip((current) => data.trips.some((trip: Trip) => trip.id === current) ? current : data.trips[0]?.id ?? "");
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load trips."); });
    return () => { active = false; };
  }, [date]);

  useEffect(() => {
    let active = true;
    fetch("/api/conductor/my-trips", { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load assigned trips.");
      if (active) setAssignedTripCount(data.totalCount);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedTrip) {
      setBookings([]);
      return;
    }
    let active = true;
    fetch(`/api/conductor/trips/${encodeURIComponent(selectedTrip)}/bookings?date=${encodeURIComponent(date)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load passengers.");
        if (active) setBookings(data.bookings);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load passengers."); });
    return () => { active = false; };
  }, [selectedTrip, date]);

  useEffect(() => {
    if (!scannerEnabled) return;
    let active = true;
    void import("html5-qrcode").then(async ({ Html5Qrcode }) => {
      if (!active) return;
      const scanner = new Html5Qrcode("conductor-qr-reader");
      scannerRef.current = scanner;
      try {
        await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 240, height: 240 } }, (value) => {
          if (!scanLock.current) void checkTicket(value);
        }, () => undefined);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not start the camera. Check browser camera permissions.");
        setScannerEnabled(false);
      }
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load the QR scanner."));
    return () => {
      active = false;
      const current = scannerRef.current;
      scannerRef.current = null;
      if (current) void current.stop().then(() => current.clear()).catch(() => undefined);
    };
  }, [scannerEnabled]);

  async function checkTicket(token: string) {
    if (scanLock.current || !token.trim()) return;
    scanLock.current = true;
    setBusy(true);
    setError("");
    setScanResult(null);
    try {
      const response = await fetch("/api/conductor/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not check ticket.");
      setScanResult(data);
      setScannerEnabled(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check ticket.");
    } finally {
      setBusy(false);
      scanLock.current = false;
    }
  }

  async function markBoarded() {
    if (!scanResult?.bookingId) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/conductor/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: scanResult.bookingId, stopDistanceKm: scanResult.pickup?.distanceFromStartKm ?? 0 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not mark passenger boarded.");
      setScanResult({ ...scanResult, boardedAt: data.remainingSeatNumbers?.length ? undefined : data.boardedAt, boardedSeatNumbers: data.boardedSeatNumbers, remainingSeatNumbers: data.remainingSeatNumbers });
      setBookings((current) => current.map((booking) => booking.bookingId === scanResult.bookingId ? { ...booking, boardedAt: data.boardedAt, boardingStatus: "Boarded", status: "BOARDED" } : booking));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not mark passenger boarded.");
    } finally {
      setBusy(false);
    }
  }

  const filteredBookings = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return bookings;
    return bookings.filter((booking) =>
      booking.passengerName.toLowerCase().includes(term) ||
      (booking.phone || "").toLowerCase().includes(term) ||
      booking.bookingId.toLowerCase().includes(term) ||
      booking.ticketCode.toLowerCase().includes(term)
    );
  }, [bookings, search]);

  function shiftDate(days: number) {
    const value = new Date(`${date}T00:00:00`);
    value.setDate(value.getDate() + days);
    setDate(localDate(value));
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 bg-[#F8F7F3] px-3 py-5 text-[#242321] sm:px-6 sm:py-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Boarding control</p><h1 className="mt-1 font-serif text-2xl font-bold text-[#242321]">Conductor dashboard</h1><a href="/conductor/my-trips" className="mt-2 inline-block text-sm font-semibold text-brand-700 underline">My Trips</a></div>
        <div className="flex flex-wrap items-center gap-4"><a href="/settings" className="rounded-lg border border-brand-200 px-3 py-2 text-sm font-semibold text-brand-700 transition hover:bg-brand-50">Back to my account</a><a href="/" className="text-sm font-semibold text-brand-700">View Rajveer Travels</a><form method="post" action="/api/logout"><button type="submit" className="text-sm font-semibold text-gray-600">Sign out</button></form></div>
      </header>
      <a href="/conductor/todays-passengers" className="inline-flex rounded-full bg-brand-600 px-5 py-2.5 text-sm font-bold text-white">Open per-seat passenger list</a>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section className="rounded-2xl border border-[#EAE5DD] bg-white shadow-sm p-4 text-sm text-gray-700">Trips are shown from 3 hours before to 2 hours after departure.</section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl bg-gray-950 p-5 text-white"><p className="text-sm text-gray-300">Trips in the conductor window</p><p className="mt-1 text-3xl font-bold">{trips.length}</p></div>
        <div className="rounded-xl bg-brand-700 p-5 text-white"><p className="text-sm text-brand-100">Passengers expected</p><p className="mt-1 text-3xl font-bold">{expectedPassengers}</p></div>
        <a href="/conductor/my-trips" className="rounded-xl bg-amber-500 p-5 text-white shadow-sm transition hover:bg-amber-600"><p className="text-sm font-semibold text-amber-50">My Trips</p><p className="mt-1 text-3xl font-bold">{assignedTripCount}</p><span className="mt-2 inline-block text-sm font-semibold underline">View assigned trips</span></a>
      </section>

      <section className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.8fr)]">
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-gray-950">Trips</h2>
          {trips.map((trip) => (
            <button key={trip.id} onClick={() => setSelectedTrip(trip.id)} className={`w-full rounded-2xl border border-[#EAE5DD] p-4 text-left shadow-sm transition ${selectedTrip === trip.id ? "border-brand-500 bg-brand-50" : "border-gray-200 bg-white"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2"><strong>{trip.bus.busNumber} · {trip.route.source} → {trip.route.destination}</strong><span className="text-sm font-semibold text-brand-700">{trip.bookedSeats}/{trip.totalSeats} seats</span></div>
              <p className="mt-2 text-sm text-gray-600">{new Date(trip.departureTime).toLocaleTimeString()} – {new Date(trip.arrivalTime).toLocaleTimeString()}</p>
              <p className="mt-1 text-xs text-gray-500">Pickup: {trip.route.pickupPoint || trip.route.source} · Drop: {trip.route.dropPoint || trip.route.destination}</p>
            </button>
          ))}
          {trips.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-gray-500">No trips for this date.</p>}

          {selectedTrip && <section className="hidden">
            <h2 className="text-lg font-bold">Passenger list</h2>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, phone, booking ID" className="w-full rounded-lg border px-3 py-2" />
            {filteredBookings.map((booking) => <article key={booking.bookingId} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2"><strong>{booking.passengerName}</strong><span className={`rounded-full px-2 py-1 text-xs ${booking.boardedAt ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}>{booking.boardingStatus}</span></div>
              <p className="break-all text-sm text-gray-600">{booking.phone || "No phone"} · {booking.seats.map((seat) => `${seat.seatNumber}${seat.seatType ? ` (${seat.seatType})` : ""}`).join(", ")}</p>
              <p className="break-all text-xs text-gray-500">Booking {booking.bookingId} · {booking.ticketCode}</p>
            </article>)}
            {filteredBookings.length === 0 && <p className="text-sm text-gray-500">No matching passengers.</p>}
          </section>}
        </div>

        <section className="space-y-3 rounded-2xl border border-[#EAE5DD] bg-white shadow-sm p-4">
          <h2 className="text-lg font-bold">Scan ticket</h2>
          <button onClick={() => setScannerEnabled((enabled) => !enabled)} className="w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white">{scannerEnabled ? "Stop camera" : "Scan with camera"}</button>
          {scannerEnabled && <div id="conductor-qr-reader" className="w-full overflow-hidden rounded-lg" />}
          <div className="space-y-2 border-t pt-3">
            <label className="block text-sm font-medium text-gray-700">Or enter booking ID / ticket code<input value={manualToken} onChange={(event) => setManualToken(event.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <button disabled={busy || !manualToken.trim()} onClick={() => void checkTicket(manualToken)} className="w-full rounded-lg border px-4 py-2 font-semibold disabled:opacity-50">{busy ? "Checking..." : "Check ticket"}</button>
          </div>
          {scanResult && <article className={`space-y-3 rounded-xl border p-4 ${scanResult.valid ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}>
            <div className={`text-center text-2xl font-black ${scanResult.valid ? "text-green-700" : "text-red-700"}`}>{scanResult.valid ? "VALID" : "INVALID"}</div>
            {scanResult.valid ? <>
              <p className="text-center text-sm text-green-800">{scanResult.boardedAt ? "Ticket already boarded" : "Ticket is valid for boarding"}</p>
              <div className="space-y-1 break-words text-sm text-gray-800">
                <p><strong>Passenger:</strong> {scanResult.customerName}</p><p><strong>Phone:</strong> {scanResult.phone || "—"}</p>
                <p><strong>Already used seats:</strong> {scanResult.boardedSeatNumbers?.join(", ") || "None"} · <strong>Remaining:</strong> {scanResult.remainingSeatNumbers?.join(", ") || "None"}</p>
                <p><strong>Bus:</strong> {scanResult.busNumber} · {scanResult.route?.source} → {scanResult.route?.destination}</p>
                <p><strong>Date/time:</strong> {scanResult.travelDate ? new Date(scanResult.travelDate).toLocaleDateString() : ""} · {scanResult.departureTime ? new Date(scanResult.departureTime).toLocaleTimeString() : ""}</p>
                <p><strong>Seats:</strong> {scanResult.seatTypes?.map((seat) => `${seat.seatNumber} (${seat.type})`).join(", ") || scanResult.seats?.join(", ")}</p><p><strong>Paid:</strong> Rs. {scanResult.amountPaid} · {scanResult.paymentStatus}</p>
              </div>
              {!!scanResult.remainingSeatNumbers?.length && <button disabled={busy} onClick={() => void markBoarded()} className="w-full rounded-lg bg-green-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Updating..." : "Mark remaining seats boarded"}</button>}
            </> : <p className="text-center text-sm text-red-800">{scanResult.reason}</p>}
            <button onClick={() => { setScanResult(null); setManualToken(""); scanLock.current = false; }} className="w-full rounded-lg border border-current px-4 py-2 font-semibold">Scan next ticket</button>
          </article>}
        </section>
      </section>
    </main>
  );
}
