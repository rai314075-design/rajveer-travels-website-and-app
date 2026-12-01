"use client";

import { FormEvent, useState } from "react";

type ScanResult = {
  success: boolean;
  message?: string;
  error?: string;
  passenger?: string;
  phone?: string | null;
  seatNumber?: string;
  trip?: { bus: { busNumber: string }; route: { source: string; destination: string } };
};

export default function AdminScanPage() {
  const [ticketCode, setTicketCode] = useState("");
  const [tripId, setTripId] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const isQrPayload = ticketCode.trim().split(".").length === 3;
      if (!isQrPayload && (!tripId.trim() || !manualReason.trim())) {
        setResult({ success: false, error: "Select a trip and enter a reason for manual check-in." });
        return;
      }
      const response = await fetch("/api/admin/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketCode,
          ...(tripId.trim() ? { tripId: tripId.trim() } : {}),
          ...(manualReason.trim() ? { manualReason: manualReason.trim() } : {}),
        }),
      });
      const data = await response.json().catch(() => ({ error: "Scan failed" }));
      setResult({ ...data, success: response.ok });
      if (response.ok) {
        setTicketCode("");
        setManualReason("");
      }
    } catch {
      setResult({ success: false, error: "Could not reach the server. No boarding was recorded." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Boarding control</p>
        <h1 className="mt-1 text-3xl font-bold text-gray-950">Scan ticket</h1>
        <p className="mt-2 text-sm text-gray-500">Paste the QR payload or enter the ticket code. Success is shown only after the server confirms boarding.</p>
      </div>
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <label className="block text-sm font-medium text-gray-700">
          Ticket code or QR payload
          <textarea required value={ticketCode} onChange={(event) => setTicketCode(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-gray-300 p-3 font-mono text-sm" autoFocus placeholder="Scan/paste the signed QR, or enter a ticket code for manual check-in" />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Trip ID <span className="font-normal text-gray-500">(manual check-in only)</span>
          <input value={tripId} onChange={(event) => setTripId(event.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Manual check-in reason <span className="font-normal text-gray-500">(required for manual check-in)</span>
          <input value={manualReason} onChange={(event) => setManualReason(event.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <button disabled={loading} className="w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
          {loading ? "Checking..." : "Check in passenger"}
        </button>
      </form>
      {result && (
        <section className={`rounded-xl border p-5 ${result.success ? "border-green-200 bg-green-50 text-green-950" : "border-red-200 bg-red-50 text-red-950"}`} aria-live="polite">
          <h2 className="text-xl font-bold">{result.success ? "VALID - Boarded" : "Scan rejected"}</h2>
          <p className="mt-2 text-sm">{result.success ? result.message : result.error}</p>
          {result.success && (
            <div className="mt-4 space-y-1 text-sm">
              <p><strong>Passenger:</strong> {result.passenger}</p>
              <p><strong>Seat:</strong> {result.seatNumber}</p>
              <p><strong>Trip:</strong> {result.trip?.bus.busNumber} · {result.trip?.route.source} → {result.trip?.route.destination}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
