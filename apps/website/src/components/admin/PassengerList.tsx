"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, formatTime } from "@/lib/formatDate";

function maskPassengerPhone(value: string | null) {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 5) return "*".repeat(Math.max(4, digits.length));
  return `${digits.slice(0, 2)}${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}`;
}

type Row = { bookingId: string; ticketCode: string; passengerName: string; phone: string | null; email: string | null; seatNumber: string; pickupPoint: string; pickupDistanceKm: number; dropPoint: string; farePaid: number; boarded: boolean; boardedAt: string | null; boardedBy: string | null; trip: { id: string; departureTime: string; bus: { busNumber: string; operatorName: string }; route: { source: string; destination: string } } };
type Payload = { rows: Row[]; page: number; pageSize: number; totalRows: number; totalPages: number; cancelledOrRefundedCount: number; filters: { buses: { id: string; busNumber: string }[]; routes: { id: string; source: string; destination: string }[]; operators?: { id: string; name: string }[] } };

function PhoneReveal({ bookingId, seatNumber, phone, canReveal }: { bookingId: string; seatNumber: string; phone: string | null; canReveal: boolean }) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function reveal() {
    setError("");
    try {
      const response = await fetch("/api/admin/todays-passengers/reveal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, seatNumber }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not reveal phone.");
      setRevealed(data.phone ?? "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not reveal phone."); }
  }
  return <span className="inline-flex items-center gap-2">{revealed ?? maskPassengerPhone(phone) ?? "No phone"}{canReveal && phone && revealed === null && <button onClick={() => void reveal()} className="text-xs font-semibold text-brand-700">Reveal (audited)</button>}{error && <span role="alert" className="text-xs text-red-700">{error}</span>}</span>;
}

export default function PassengerList({ endpoint, canBoard = false, canExport = false, canRevealPhone = false, visualVariant = "admin" }: { endpoint: string; canBoard?: boolean; canExport?: boolean; canRevealPhone?: boolean; visualVariant?: "admin" | "conductor" }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [boarded, setBoarded] = useState("all");
  const [busId, setBusId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [operatorId, setOperatorId] = useState("");
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState("");

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: "50", boarded });
    if (search) params.set("search", search);
    if (busId) params.set("busId", busId);
    if (routeId) params.set("routeId", routeId);
    if (operatorId) params.set("operatorId", operatorId);
    const response = await fetch(`${endpoint}?${params}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load passengers.");
    setPayload(data);
    setError("");
  }, [endpoint, page, boarded, search, busId, routeId, operatorId]);

  useEffect(() => {
    void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load passengers."));
    if (!endpoint.includes("/conductor/")) return;
    const timer = window.setInterval(() => { void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Could not refresh passengers.")); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load, endpoint]);

  async function action(row: Row, actionType: "board" | "undo") {
    const key = `${row.bookingId}:${row.seatNumber}`;
    if (actionType === "undo" && !window.confirm(`Undo boarding for seat ${row.seatNumber}?`)) return;
    if (actionType === "board" && !window.confirm(`Mark ${row.passengerName}, seat ${row.seatNumber}, as boarded?`)) return;
    setBusyKey(key);
    try {
      const path = actionType === "board" ? "/api/conductor/board" : "/api/conductor/board/undo";
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(actionType === "board" ? { bookingId: row.bookingId, seatNumber: row.seatNumber, stopDistanceKm: row.pickupDistanceKm } : { bookingId: row.bookingId, seatNumber: row.seatNumber }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update boarding.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update boarding."); }
    finally { setBusyKey(""); }
  }

  async function exportCsv() {
    const params = new URLSearchParams({ boarded });
    if (search) params.set("search", search);
    if (busId) params.set("busId", busId);
    if (routeId) params.set("routeId", routeId);
    if (operatorId) params.set("operatorId", operatorId);
    const response = await fetch(`${endpoint}/export?${params}`);
    if (!response.ok) { const body = await response.json(); setError(body.error || "Could not export passengers."); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "todays-passengers.csv"; anchor.click(); URL.revokeObjectURL(url);
  }

  const conductor = visualVariant === "conductor";
  return <main className={`space-y-5 ${conductor ? "rounded-2xl bg-[#F8F7F3] p-4 text-[#242321] sm:p-6" : ""}`}>
    <header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className={`text-2xl font-bold ${conductor ? "font-serif text-[#242321]" : "text-gray-950"}`}>Today’s Passengers</h1><p className="mt-1 text-sm text-gray-600">Passenger rows are paginated by seat. Cancelled/refunded count: {payload?.cancelledOrRefundedCount ?? 0}</p></div>{canExport && <button onClick={() => void exportCsv()} className="rounded-full bg-gray-950 px-4 py-2 text-sm font-semibold text-white">Export CSV</button>}</header>
    <section className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <input className="rounded-lg border px-3 py-2" placeholder="Search passenger, seat or ticket" value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} />
      <select className="rounded-lg border px-3 py-2" value={boarded} onChange={(event) => { setPage(1); setBoarded(event.target.value); }}><option value="all">All boarding states</option><option value="boarded">Boarded</option><option value="not_boarded">Not boarded</option></select>
      {payload?.filters.operators && <select className="rounded-lg border px-3 py-2" value={operatorId} onChange={(event) => { setPage(1); setOperatorId(event.target.value); }}><option value="">All operators</option>{payload.filters.operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</select>}
      <select className="rounded-lg border px-3 py-2" value={busId} onChange={(event) => { setPage(1); setBusId(event.target.value); }}><option value="">All buses</option>{payload?.filters.buses.map((bus) => <option key={bus.id} value={bus.id}>{bus.busNumber}</option>)}</select>
      <select className="rounded-lg border px-3 py-2" value={routeId} onChange={(event) => { setPage(1); setRouteId(event.target.value); }}><option value="">All routes</option>{payload?.filters.routes.map((route) => <option key={route.id} value={route.id}>{route.source} → {route.destination}</option>)}</select>
    </section>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <section className="space-y-3">{payload?.rows.map((row) => { const key = `${row.bookingId}:${row.seatNumber}`; return <article key={key} className="rounded-xl border bg-white p-4 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold text-gray-950">{row.passengerName} · Seat {row.seatNumber}</h2><p className="text-sm text-gray-600">{row.trip.bus.busNumber} · {row.trip.route.source} → {row.trip.route.destination} · {formatDateTime(row.trip.departureTime)}</p><p className="text-sm text-gray-600">Ticket {row.ticketCode} · {row.pickupPoint} → {row.dropPoint}</p><p className="text-sm text-gray-600">{<PhoneReveal bookingId={row.bookingId} seatNumber={row.seatNumber} phone={row.phone} canReveal={canRevealPhone} />}{row.email ? ` · ${row.email}` : ""} · ₹{row.farePaid}</p></div><div className="flex items-center gap-2"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${row.boarded ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>{row.boarded ? `Boarded${row.boardedAt ? ` ${formatTime(row.boardedAt)}` : ""}` : "Not boarded"}</span>{canBoard && !row.boarded && <button disabled={busyKey === key} onClick={() => void action(row, "board")} className="rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white">Board</button>}{canBoard && row.boarded && <button disabled={busyKey === key} onClick={() => void action(row, "undo")} className="rounded-lg border px-3 py-2 text-xs font-semibold">Undo</button>}</div></div></article>; })}{payload && payload.rows.length === 0 && <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-gray-600">No passengers found for these filters.</p>}</section>
    <footer className="flex items-center justify-between rounded-xl border bg-white p-3 text-sm"><span>{payload ? `${payload.totalRows} passenger rows · page ${payload.page} of ${Math.max(payload.totalPages, 1)}` : "Loading passengers…"}</span><div className="flex gap-2"><button disabled={!payload || page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded border px-3 py-1 disabled:opacity-40">Previous</button><button disabled={!payload || page >= payload.totalPages} onClick={() => setPage((value) => value + 1)} className="rounded border px-3 py-1 disabled:opacity-40">Next</button></div></footer>
  </main>;
}
