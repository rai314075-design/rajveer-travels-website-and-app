"use client";

import { useEffect, useState } from "react";

type Conductor = {
  id: string;
  name: string;
  phone: string | null;
  email: string;
  isActive: boolean;
  assignedBusId: string | null;
  assignedTripId: string | null;
  assignedBus?: { busNumber: string } | null;
  assignedTrip?: { departureTime: string; bus: { busNumber: string }; route: { source: string; destination: string } } | null;
};
type Bus = { id: string; busNumber: string };
type Trip = { id: string; departureTime: string; bus: { busNumber: string }; route: { source: string; destination: string } };
type Form = { name: string; phone: string; email: string; password: string; assignedBusId: string; assignedTripId: string };
const emptyForm: Form = { name: "", phone: "", email: "", password: "", assignedBusId: "", assignedTripId: "" };

export default function ConductorsPage() {
  const [conductors, setConductors] = useState<Conductor[]>([]);
  const [buses, setBuses] = useState<Bus[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const [conductorResponse, busResponse, tripResponse] = await Promise.all([
      fetch("/api/admin/conductors", { cache: "no-store" }),
      fetch("/api/admin/buses", { cache: "no-store" }),
      fetch("/api/admin/trips", { cache: "no-store" }),
    ]);
    const conductorData = await conductorResponse.json();
    if (!conductorResponse.ok) throw new Error(conductorData.error || "Could not load conductors.");
    setConductors(conductorData.conductors);
    setBuses(await busResponse.json());
    setTrips(await tripResponse.json());
  }

  useEffect(() => {
    load().catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load conductors."));
  }, []);

  function edit(conductor: Conductor) {
    setEditingId(conductor.id);
    setForm({
      name: conductor.name,
      phone: conductor.phone ?? "",
      email: conductor.email,
      password: "",
      assignedBusId: conductor.assignedBusId ?? "",
      assignedTripId: conductor.assignedTripId ?? "",
    });
    setError("");
    setMessage("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const body = {
        name: form.name,
        phone: form.phone,
        email: form.email,
        ...(form.password ? { password: form.password } : {}),
        assignedBusId: form.assignedBusId || null,
        assignedTripId: form.assignedTripId || null,
      };
      const response = await fetch(editingId ? `/api/admin/conductors/${editingId}` : "/api/admin/conductors", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.formErrors?.join(", ") || data.error || "Could not save conductor.");
      setForm(emptyForm);
      setEditingId(null);
      setMessage(editingId ? "Conductor updated." : "Conductor created.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save conductor.");
    } finally {
      setLoading(false);
    }
  }

  async function setActive(conductor: Conductor, isActive: boolean) {
    setError("");
    try {
      const response = await fetch(`/api/admin/conductors/${conductor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update conductor.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update conductor.");
    }
  }

  async function remove(conductor: Conductor) {
    if (!window.confirm(`Permanently delete conductor ${conductor.name}?`)) return;
    setError("");
    try {
      const response = await fetch(`/api/admin/conductors/${conductor.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete conductor.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete conductor.");
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Staff access</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-950">Conductors</h1>
        <p className="mt-1 text-sm text-gray-600">Manage conductor credentials and optional bus or trip assignments.</p>
      </header>
      {(error || message) && <p className={`rounded-lg p-3 text-sm ${error ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>{error || message}</p>}

      <form onSubmit={submit} className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">{editingId ? "Edit conductor" : "Add conductor"}</h2>
        <label className="text-sm font-medium text-gray-700">Name<input required minLength={2} maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <label className="text-sm font-medium text-gray-700">Phone<input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} inputMode="tel" placeholder="+911234567890" className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <label className="text-sm font-medium text-gray-700">Email<input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <label className="text-sm font-medium text-gray-700">Password{editingId && <span className="font-normal text-gray-500"> (leave blank to keep current)</span>}<input required={!editingId} minLength={8} type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
        <label className="text-sm font-medium text-gray-700">Assigned bus (optional)<select value={form.assignedBusId} onChange={(event) => setForm({ ...form, assignedBusId: event.target.value, assignedTripId: "" })} className="mt-1 w-full rounded-lg border px-3 py-2"><option value="">All buses</option>{buses.map((bus) => <option key={bus.id} value={bus.id}>{bus.busNumber}</option>)}</select></label>
        <label className="text-sm font-medium text-gray-700">Assigned trip (optional)<select value={form.assignedTripId} onChange={(event) => setForm({ ...form, assignedTripId: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2"><option value="">All trips for assigned bus / today</option>{trips.filter((trip) => !form.assignedBusId || buses.find((bus) => bus.id === form.assignedBusId)?.busNumber === trip.bus.busNumber).map((trip) => <option key={trip.id} value={trip.id}>{trip.bus.busNumber} · {trip.route.source} → {trip.route.destination} · {new Date(trip.departureTime).toLocaleString()}</option>)}</select></label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button disabled={loading} className="w-full rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50 sm:w-auto">{loading ? "Saving..." : editingId ? "Save changes" : "Create conductor"}</button>
          {editingId && <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="w-full rounded-lg border px-4 py-2 font-semibold sm:w-auto">Cancel edit</button>}
        </div>
      </form>

      <section className="grid gap-3">
        {conductors.map((conductor) => (
          <article key={conductor.id} className="grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-gray-950">{conductor.name}</h2><span className={`rounded-full px-2 py-1 text-xs ${conductor.isActive ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-600"}`}>{conductor.isActive ? "Active" : "Inactive"}</span></div>
              <p className="break-all text-sm text-gray-600">{conductor.email} · {conductor.phone || "No phone"}</p>
              <p className="text-xs text-gray-500">{conductor.assignedTrip ? `${conductor.assignedTrip.bus.busNumber} · ${conductor.assignedTrip.route.source} → ${conductor.assignedTrip.route.destination}` : conductor.assignedBus ? `Bus ${conductor.assignedBus.busNumber}` : "All of today's trips"}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => edit(conductor)} className="rounded-lg border px-3 py-2 text-sm font-semibold">Edit</button>
              <button onClick={() => void setActive(conductor, !conductor.isActive)} className="rounded-lg border px-3 py-2 text-sm font-semibold">{conductor.isActive ? "Deactivate" : "Activate"}</button>
              <button onClick={() => void remove(conductor)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700">Delete</button>
            </div>
          </article>
        ))}
        {conductors.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-gray-500">No conductors have been added.</p>}
      </section>
    </main>
  );
}
