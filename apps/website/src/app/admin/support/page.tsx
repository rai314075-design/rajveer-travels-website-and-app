"use client";

import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/formatDate";

type Complaint = { id: string; category: string; message: string; status: string; user: { name: string; email: string; phone: string | null }; booking?: { id: string; status: string; trip: { departureTime: string; bus: { busNumber: string }; route: { source: string; destination: string } } } | null };
type Refund = { id: string; amount: string; upiId: string; reason?: string | null; note?: string | null; seatNumbers?: unknown; status: string; createdAt: string; user: { name: string; email: string; phone: string | null }; booking: { id: string; status: string; payment?: { amount: string | number } | null; trip: { departureTime: string; bus: { busNumber: string }; route: { source: string; destination: string } } } };

export default function AdminSupportPage() {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [notice, setNotice] = useState("");
  const [verificationNotes, setVerificationNotes] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState<Record<string, boolean>>({});

  async function load() {
    const response = await fetch("/api/admin/support", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    setComplaints(data.complaints);
    setRefunds(data.refunds);
  }
  useEffect(() => { void load(); }, []);

  async function action(type: "COMPLAINT" | "REFUND", id: string, actionName: "RESOLVE" | "PAY" | "CANCEL") {
    const response = await fetch("/api/admin/support", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, id, action: actionName, verificationNote: verificationNotes[id] }) });
    const data = await response.json();
    setNotice(response.ok ? "Action completed." : data.error);
    if (response.ok) void load();
  }

  async function reconcile(bookingId: string) {
    const response = await fetch("/api/admin/bookings/reconcile-refund", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId }) });
    const data = await response.json().catch(() => ({}));
    setNotice(response.ok ? "Refund reconciled and seats released." : data.error || "Could not reconcile refund.");
    if (response.ok) void load();
  }

  return <div className="space-y-8">
    <h1 className="text-2xl font-bold">Complaints & Refunds</h1>
    <section><h2 className="mb-3 text-xl font-semibold">Complaints</h2><div className="space-y-3">{complaints.map((item) => <div key={item.id} className="rounded-xl bg-white p-4 shadow"><p className="font-semibold">{item.category} — {item.user.name}</p><p className="text-sm text-gray-500">{item.user.email} · {item.user.phone || "No phone"}</p>{item.booking ? <p className="mt-1 text-sm text-gray-600">Bus {item.booking.trip.bus.busNumber} · {item.booking.trip.route.source} to {item.booking.trip.route.destination} · {formatDateTime(item.booking.trip.departureTime)} · Booking {item.booking.id} ({item.booking.status})</p> : <p className="mt-1 text-sm text-gray-500">No booking was linked to this complaint.</p>}<p className="my-2">{item.message}</p>{item.status !== "RESOLVED" && <button onClick={() => void action("COMPLAINT", item.id, "RESOLVE")} className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white">Mark resolved</button>}</div>)}</div></section>
    <section><h2 className="mb-3 text-xl font-semibold">Cancellation requests</h2><div className="space-y-3">{refunds.map((item) => { const olderThan6h = item.status === "REQUESTED" && Date.now() - Date.parse(item.createdAt) > 6 * 60 * 60 * 1000; const elapsedHours = Math.floor((Date.now() - Date.parse(item.createdAt)) / 3600000); return <div key={item.id} className={`rounded-xl bg-white p-4 shadow ${olderThan6h ? "border-l-4 border-amber-500" : ""}`}>
      <p className="font-semibold">{item.user.name} — INR {item.amount}</p>
      <p className="text-sm text-gray-500">{item.user.email} · {item.user.phone ? <a className="text-brand-700 underline" href={`tel:${item.user.phone}`}>{item.user.phone}</a> : "No phone"} · Requested {formatDateTime(item.createdAt)}</p>
      <p className="text-sm text-gray-600">{item.booking.trip.bus.busNumber} · {item.booking.trip.route.source} to {item.booking.trip.route.destination} · {formatDateTime(item.booking.trip.departureTime)}</p>
      <p className="text-sm text-gray-600">Amount paid: INR {Number(item.booking.payment?.amount ?? 0).toFixed(2)} · Refund requested: INR {Number(item.amount).toFixed(2)} · Pending {elapsedHours}h{olderThan6h ? " (over 6 hours)" : ""}</p>
      <p className="mt-1 text-sm">Reason: {item.reason || "Not provided"}{item.note ? ` — ${item.note}` : ""} · Seats: {Array.isArray(item.seatNumbers) ? item.seatNumbers.filter((seat): seat is string => typeof seat === "string").join(", ") : "All booked seats"}</p>
      {item.status === "REQUESTED" ? <div className="mt-3 space-y-2">
        <textarea value={verificationNotes[item.id] ?? ""} onChange={(event) => setVerificationNotes((current) => ({ ...current, [item.id]: event.target.value.slice(0, 300) }))} placeholder="Call outcome or rejection note" maxLength={300} className="w-full rounded-lg border px-3 py-2 text-sm" />
        <div className="flex flex-wrap items-center gap-3"><button onClick={() => void action("REFUND", item.id, "CANCEL")} className="rounded-lg bg-amber-500 px-3 py-2 text-sm text-white">Reject request (keep ticket)</button>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={verified[item.id] ?? false} onChange={(event) => setVerified((current) => ({ ...current, [item.id]: event.target.checked }))} />I have verified this with the passenger on a call.</label>
          <button disabled={!verified[item.id]} onClick={() => void action("REFUND", item.id, "PAY")} className="rounded-lg bg-brand-600 px-3 py-2 text-sm text-white disabled:opacity-50">Confirm and refund</button></div>
      </div> : <div className="mt-2 flex items-center gap-3 text-sm text-gray-500"><span>Status: {item.status}</span>{(item.status === "PROCESSING" || item.booking.status === "REFUND_PROCESSING") && <button onClick={() => void reconcile(item.booking.id)} className="rounded-lg bg-brand-600 px-3 py-2 text-white">Reconcile Razorpay refund</button>}</div>}
    </div>; })}</div></section>
    {notice && <p className="text-sm text-gray-700">{notice}</p>}
  </div>;
}
