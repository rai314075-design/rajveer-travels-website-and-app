"use client";

import { useState } from "react";

type Conductor = { id: string; name: string; email: string; phone: string | null };

export default function TripConductorAssignment({ tripId }: { tripId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conductors, setConductors] = useState<Conductor[]>([]);
  const [assigned, setAssigned] = useState<Conductor[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");

  async function show() {
    setOpen((value) => !value);
    if (open || conductors.length) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/trips/${encodeURIComponent(tripId)}/conductor-assignment`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load conductors.");
      setConductors(data.conductors);
      setAssigned(data.assigned);
      setSelected(data.conductors.find((item: Conductor) => !data.assigned.some((current: Conductor) => current.id === item.id))?.id ?? "");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load conductors.");
    } finally {
      setLoading(false);
    }
  }

  async function change(conductorId: string, value: boolean) {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/trips/${encodeURIComponent(tripId)}/conductor-assignment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conductorId, assigned: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update conductor assignment.");
      const conductor = conductors.find((item) => item.id === conductorId);
      if (conductor) {
        setAssigned((current) => value ? [...current, conductor] : current.filter((item) => item.id !== conductorId));
        if (value) setSelected(conductors.find((item) => item.id !== conductorId && !assigned.some((current) => current.id === item.id))?.id ?? "");
      }
      setMessage(value ? "Conductor assigned to trip." : "Conductor unassigned from trip.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update conductor assignment.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="min-w-0">
    <button type="button" onClick={() => void show()} className="inline-flex min-h-11 items-center rounded-lg border border-brand-200 px-3 py-2 font-medium text-brand-700 hover:bg-brand-50">{open ? "Hide conductor assignment" : "Assign conductor"}</button>
    {open && <div className="mt-2 w-full rounded-lg border bg-gray-50 p-3 sm:min-w-72">
      {loading ? <p className="text-sm text-gray-600">Loading conductors…</p> : <>
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Assigned to this trip</p>
        {assigned.length ? assigned.map((conductor) => <div key={conductor.id} className="mt-2 flex items-center justify-between gap-2 text-sm"><span>{conductor.name}</span><button type="button" disabled={saving} onClick={() => void change(conductor.id, false)} className="rounded border px-2 py-1 text-red-700 disabled:opacity-50">Unassign</button></div>) : <p className="mt-1 text-sm text-gray-600">No conductor assigned.</p>}
        <div className="mt-3 flex gap-2"><select aria-label="Conductor to assign" value={selected} onChange={(event) => setSelected(event.target.value)} className="min-w-0 flex-1 rounded border px-2 py-2 text-sm"><option value="">Select conductor</option>{conductors.filter((item) => !assigned.some((current) => current.id === item.id)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button type="button" disabled={!selected || saving} onClick={() => void change(selected, true)} className="rounded bg-brand-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Assign</button></div>
      </>}
      {message && <p role="status" className="mt-2 text-xs text-gray-700">{message}</p>}
    </div>}
  </div>;
}
