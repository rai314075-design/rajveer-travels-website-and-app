"use client";

import Link from "next/link";
import { useState } from "react";

export default function SoldOutActions({ busId, tripId, busNumber }: { busId: string; tripId: string; busNumber: string }) {
  const [busy, setBusy] = useState(false);

  async function reopen() {
    setBusy(true);
    const response = await fetch(`/api/admin/sold-out-buses/${busId}/re-open`, { method: "POST" });
    if (!response.ok) window.alert((await response.json().catch(() => null))?.error ?? "Unable to re-open listing");
    else window.location.reload();
    setBusy(false);
  }

  async function archive() {
    if (!window.confirm(`Archive ${busNumber}?`)) return;
    setBusy(true);
    const response = await fetch(`/api/buses/${busId}`, { method: "DELETE" });
    if (!response.ok) window.alert((await response.json().catch(() => null))?.error ?? "Unable to archive bus");
    else window.location.reload();
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Link href={`/admin/bookings?tripId=${tripId}`} className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">View passengers</Link>
      <button type="button" disabled={busy} onClick={reopen} className="rounded-lg border border-green-200 px-3 py-1.5 font-medium text-green-700 hover:bg-green-50 disabled:opacity-50">Re-open / add seats</button>
      <button type="button" disabled={busy} onClick={archive} className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">Archive</button>
    </div>
  );
}
