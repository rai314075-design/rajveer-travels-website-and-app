"use client";

import { useEffect, useState } from "react";

type RouteStop = { name: string; point: string; distanceFromSource: number; fare: number; seatFare?: number; sleeperFare?: number; distanceKm?: number; order?: number };
type RouteStopDraft = RouteStop & { id: string };

type RouteRow = {
  id: string;
  source: string;
  destination: string;
  pickupPoint?: string | null;
  dropPoint?: string | null;
  distanceKm: number;
  durationMins: number;
  scheduledTripCount: number;
  stops: RouteStop[];
};

type EditableRouteInfo = {
  id: string;
  source: string;
  destination: string;
  pickupPoint: string;
  dropPoint: string;
  pickupAddress: string;
  pickupMapsUrl: string;
  dropAddress: string;
  dropMapsUrl: string;
};

function validateRoutePrices(stops: RouteStopDraft[], destinationSeatFare: number, destinationSleeperFare: number | undefined) {
  const rows = [{ seatFare: 0, sleeperFare: 0 }, ...stops, { seatFare: destinationSeatFare, sleeperFare: destinationSleeperFare }];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const location = index === 0 ? "starting city" : index === rows.length - 1 ? "destination" : `stop ${index}`;
    for (const [label, value] of [["seat", row.seatFare], ["sleeper", row.sleeperFare]] as const) {
      if (value === undefined || !Number.isFinite(value) || value < 0 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) {
        return `Enter a ${label} price for the ${location} (0 or more, at most 2 decimals).`;
      }
      const previous = rows[index - 1];
      const previousValue = previous?.[label === "seat" ? "seatFare" : "sleeperFare"];
      if (previousValue !== undefined && value <= previousValue) return `${label === "seat" ? "Seat" : "Sleeper"} price for the ${location} must be higher than the previous stop.`;
    }
  }
  return "";
}

function StopsEditor({ stops, onChange, source, destination, distanceKm, destinationSeatFare, destinationSleeperFare, onDestinationSeatFareChange, onDestinationSleeperFareChange }: { stops: RouteStopDraft[]; onChange: (stops: RouteStopDraft[]) => void; source: string; destination: string; distanceKm: number; destinationSeatFare: number; destinationSleeperFare?: number; onDestinationSeatFareChange: (fare: number) => void; onDestinationSleeperFareChange: (fare: number | undefined) => void }) {
  const [dragged, setDragged] = useState<number | null>(null);
  const update = (id: string, changes: Partial<RouteStop>) => onChange(stops.map((stop) => stop.id === id ? { ...stop, ...changes } : stop));
  const priceError = validateRoutePrices(stops, destinationSeatFare, destinationSleeperFare);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length || from === to) return;
    const next = [...stops];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next);
  };
  const routePoints = [
    { distanceFromSource: 0, fare: 0, seatFare: 0, sleeperFare: 0 },
    ...stops,
    { distanceFromSource: distanceKm, fare: destinationSeatFare, seatFare: destinationSeatFare, sleeperFare: destinationSleeperFare },
  ];
  const addableGaps = routePoints.slice(0, -1).flatMap((from, index) => {
    const to = routePoints[index + 1];
    const seatDifference = (to.seatFare ?? to.fare) - (from.seatFare ?? from.fare);
    const sleeperDifference = (to.sleeperFare ?? to.seatFare ?? to.fare) - (from.sleeperFare ?? from.seatFare ?? from.fare);
    return to.distanceFromSource - from.distanceFromSource >= 0.02 && seatDifference > 0 && sleeperDifference > 0
      ? [{ index, from, to, score: (to.distanceFromSource - from.distanceFromSource) * Math.max(seatDifference, sleeperDifference, 0.01) }]
      : [];
  });
  const canAddStop = addableGaps.length > 0;
  const addStop = () => {
    if (!canAddStop) return;
    const gap = addableGaps.reduce((best, candidate) => candidate.score > best.score ? candidate : best);
    const seatFare = Number((((gap.from.seatFare ?? gap.from.fare) + (gap.to.seatFare ?? gap.to.fare)) / 2).toFixed(2));
    const sleeperFare = Number((((gap.from.sleeperFare ?? gap.from.seatFare ?? gap.from.fare) + (gap.to.sleeperFare ?? gap.to.seatFare ?? gap.to.fare)) / 2).toFixed(2));
    const stop = {
      id: crypto.randomUUID(),
      name: "",
      point: "",
      distanceFromSource: Number(((gap.from.distanceFromSource + gap.to.distanceFromSource) / 2).toFixed(2)),
      fare: seatFare,
      seatFare,
      sleeperFare,
    };
    const next = [...stops];
    next.splice(gap.index, 0, stop);
    onChange(next);
  };
  return <section className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:col-span-6">
    <div><h3 className="font-semibold text-gray-900">Intermediate stops</h3><p className="text-xs text-gray-500">Drag a row to reorder. Distances are measured from {source || "the source"}.</p></div>
    <p className="text-xs text-gray-600">City is the town shown in the route. Pickup / drop point is the exact boarding location, such as a bus stand or landmark. Prices are cumulative from the starting city; the source itself is 0 for both seat types.</p>
    <div className="grid grid-cols-1 gap-2 text-xs font-semibold text-gray-500 lg:grid-cols-[1fr_1fr_7rem_8rem_8rem_auto]"><span>Stop / city</span><span>Pickup / drop point</span><span>Distance from start (km)</span><span>Seat price (₹)</span><span>Sleeper price (₹)</span><span /></div>
    <div className="grid grid-cols-1 items-center gap-2 rounded border bg-white px-2 py-2 text-sm lg:grid-cols-[1fr_1fr_7rem_8rem_8rem_auto]"><span>{source || "Source city"}</span><span>{source || "Source point"}</span><span>0 km</span><div><input aria-label="Origin seat price" type="number" inputMode="decimal" min="0" step="0.01" readOnly value={0} className="min-h-11 w-full rounded border bg-gray-50 px-2 py-2" /><span className="text-[11px] text-gray-500">Start</span></div><div><input aria-label="Origin sleeper price" type="number" inputMode="decimal" min="0" step="0.01" readOnly value={0} className="min-h-11 w-full rounded border bg-gray-50 px-2 py-2" /><span className="text-[11px] text-gray-500">Start</span></div><span /></div>
    {stops.map((stop, index) => <div key={stop.id} draggable onDragStart={() => setDragged(index)} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (dragged !== null) move(dragged, index); setDragged(null); }} className="grid grid-cols-1 items-center gap-2 rounded border bg-white p-2 lg:grid-cols-[1fr_1fr_7rem_8rem_8rem_auto]">
      <input aria-label={`Stop ${index + 1} city`} placeholder="e.g. Agra" value={stop.name} onChange={(event) => update(stop.id, { name: event.target.value })} className="min-h-11 min-w-0 rounded border px-2 py-2" />
      <input aria-label={`Stop ${index + 1} point`} placeholder="e.g. Agra bypass parking" value={stop.point} onChange={(event) => update(stop.id, { point: event.target.value })} className="min-h-11 min-w-0 rounded border px-2 py-2" />
      <label className="text-xs text-gray-500">Km from start<input aria-label={`Stop ${index + 1} distance from route start in kilometres`} type="number" min="0" max={distanceKm} step="0.01" value={stop.distanceFromSource} onChange={(event) => update(stop.id, { distanceFromSource: Number(event.target.value) })} className="mt-1 min-h-11 w-full rounded border px-2 py-2 text-sm text-gray-900" /></label>
      <label className="text-xs text-gray-500">Seat price (₹)<input aria-label={`Stop ${index + 1} seat price from route start in rupees`} type="number" inputMode="decimal" min="0" step="0.01" required value={stop.seatFare ?? ""} onChange={(event) => { const seatFare = event.target.value === "" ? undefined : Number(event.target.value); update(stop.id, { seatFare, ...(seatFare === undefined ? {} : { fare: seatFare }) }); }} aria-invalid={Boolean(priceError)} className="mt-1 min-h-11 w-full rounded border px-2 py-2 text-sm text-gray-900" /></label>
      <label className="text-xs text-gray-500">Sleeper price (₹)<input aria-label={`Stop ${index + 1} sleeper price from route start in rupees`} type="number" inputMode="decimal" min="0" step="0.01" required value={stop.sleeperFare ?? ""} onChange={(event) => update(stop.id, { sleeperFare: event.target.value === "" ? undefined : Number(event.target.value) })} aria-invalid={Boolean(priceError)} className="mt-1 min-h-11 w-full rounded border px-2 py-2 text-sm text-gray-900" /></label>
      <div className="flex flex-wrap gap-1"><button type="button" aria-label="Move stop up" onClick={() => move(index, index - 1)} className="min-h-11 min-w-11 rounded border px-2 py-1">↑</button><button type="button" aria-label="Move stop down" onClick={() => move(index, index + 1)} className="min-h-11 min-w-11 rounded border px-2 py-1">↓</button><button type="button" aria-label="Remove stop" onClick={() => onChange(stops.filter((item) => item.id !== stop.id))} className="min-h-11 min-w-11 rounded border border-red-200 px-2 py-1 text-red-600">×</button></div>
    </div>)}
    <div className="grid grid-cols-1 items-center gap-2 rounded border bg-white px-2 py-2 text-sm lg:grid-cols-[1fr_1fr_7rem_8rem_8rem_auto]"><span>{destination || "Destination city"}</span><span>{destination || "Destination point"}</span><span>{distanceKm || "Total"} km</span><label className="text-xs text-gray-500">Seat price (₹)<input aria-label="Destination seat price from origin" type="number" inputMode="decimal" min="0" step="0.01" required value={destinationSeatFare} onChange={(event) => onDestinationSeatFareChange(Number(event.target.value))} aria-invalid={Boolean(priceError)} className="mt-1 min-h-11 w-full rounded border px-2 py-2" /></label><label className="text-xs text-gray-500">Sleeper price (₹)<input aria-label="Destination sleeper price from origin" type="number" inputMode="decimal" min="0" step="0.01" required value={destinationSleeperFare ?? ""} onChange={(event) => onDestinationSleeperFareChange(event.target.value === "" ? undefined : Number(event.target.value))} aria-invalid={Boolean(priceError)} className="mt-1 min-h-11 w-full rounded border px-2 py-2" /></label><span>End</span></div>
    {priceError && <p role="alert" className="text-sm text-red-700">{priceError}</p>}
    <button type="button" disabled={!canAddStop} onClick={addStop} title={canAddStop ? "Add another intermediate stop" : "There is no room between the current stops. Adjust stop distances or fares to create a gap."} className="min-h-11 rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 disabled:cursor-not-allowed disabled:opacity-50">+ Add stop</button>
  </section>;
}

export default function AdminRoutesPage() {
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const emptyForm = { source: "", destination: "", pickupPoint: "", dropPoint: "", distanceKm: 0, durationMins: 0, destinationSeatFare: 799, destinationSleeperFare: 799 as number | undefined, stops: [] as RouteStopDraft[] };
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [editingInfo, setEditingInfo] = useState<EditableRouteInfo | null>(null);
  const [savingInfo, setSavingInfo] = useState(false);
  const [editingStopsId, setEditingStopsId] = useState<string | null>(null);
  const [editingStops, setEditingStops] = useState<RouteStopDraft[]>([]);
  const [editingDistance, setEditingDistance] = useState(0);
  const [editingDestinationSeatFare, setEditingDestinationSeatFare] = useState(799);
  const [editingDestinationSleeperFare, setEditingDestinationSleeperFare] = useState<number | undefined>(799);
  const [savingStops, setSavingStops] = useState(false);

  async function loadRoutes() {
    const res = await fetch("/api/admin/routes");
    const loaded = await res.json() as RouteRow[];
    setRoutes(loaded);
    return loaded;
  }

  function openStopsEditor(route: RouteRow) {
    setEditingStopsId(route.id);
    setEditingStops(route.stops.slice(1, -1).map(({ name, point, distanceFromSource, fare, seatFare, sleeperFare }) => {
      const currentSeatFare = seatFare ?? fare;
      return { id: crypto.randomUUID(), name, point, distanceFromSource, fare: currentSeatFare, seatFare: currentSeatFare, sleeperFare: sleeperFare ?? currentSeatFare };
    }));
    setEditingDistance(route.distanceKm);
    const destinationStop = route.stops[route.stops.length - 1];
    const currentDestinationSeatFare = destinationStop?.seatFare ?? destinationStop?.fare ?? 799;
    setEditingDestinationSeatFare(currentDestinationSeatFare);
    setEditingDestinationSleeperFare(destinationStop?.sleeperFare ?? currentDestinationSeatFare);
  }

  useEffect(() => {
    void loadRoutes().then((loaded) => {
      const requestedRouteId = new URLSearchParams(window.location.search).get("editStops");
      const requestedRoute = loaded.find((route) => route.id === requestedRouteId);
      if (requestedRoute) openStopsEditor(requestedRoute);
    });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const priceError = validateRoutePrices(form.stops, form.destinationSeatFare, form.destinationSleeperFare);
    if (priceError) { setError(priceError); return; }
    setLoading(true);
    setError("");
    const res = await fetch("/api/admin/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        distanceKm: Number(form.distanceKm),
        durationMins: Number(form.durationMins),
        stops: [
          { name: form.source.trim(), point: form.pickupPoint.trim() || form.source.trim(), distanceFromSource: 0, fare: 0, seatFare: 0, sleeperFare: 0, order: 0 },
          ...form.stops.map((stop, index) => ({ name: stop.name, point: stop.point, distanceFromSource: stop.distanceFromSource, fare: Number(stop.seatFare), seatFare: Number(stop.seatFare), sleeperFare: Number(stop.sleeperFare), order: index + 1 })),
          { name: form.destination.trim(), point: form.dropPoint.trim() || form.destination.trim(), distanceFromSource: Number(form.distanceKm), fare: Number(form.destinationSeatFare), seatFare: Number(form.destinationSeatFare), sleeperFare: Number(form.destinationSleeperFare), order: form.stops.length + 1 },
        ],
      }),
    });
    setLoading(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error?.formErrors?.join(", ") || "Failed to add route");
      return;
    }
    setForm(emptyForm);
    loadRoutes();
  }

  async function saveStops(route: RouteRow) {
    const priceError = validateRoutePrices(editingStops, editingDestinationSeatFare, editingDestinationSleeperFare);
    if (priceError) { setError(priceError); return; }
    setSavingStops(true);
    setError("");
    const stops = [
      { name: route.source, point: route.pickupPoint || route.source, distanceFromSource: 0, fare: 0, seatFare: 0, sleeperFare: 0, order: 0 },
      ...editingStops.map((stop, index) => ({ name: stop.name, point: stop.point, distanceFromSource: stop.distanceFromSource, fare: Number(stop.seatFare), seatFare: Number(stop.seatFare), sleeperFare: Number(stop.sleeperFare), order: index + 1 })),
      { name: route.destination, point: route.dropPoint || route.destination, distanceFromSource: editingDistance, fare: editingDestinationSeatFare, seatFare: editingDestinationSeatFare, sleeperFare: Number(editingDestinationSleeperFare), order: editingStops.length + 1 },
    ];
    try {
      const response = await fetch(`/api/admin/routes/${encodeURIComponent(route.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ distanceKm: editingDistance, stops }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || "Could not save stops.");
      setEditingStopsId(null);
      await loadRoutes();
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Could not save stops."); }
    finally { setSavingStops(false); }
  }

  async function handleRemove(route: RouteRow) {
    if (!window.confirm(`Remove ${route.source} to ${route.destination} from active routes?`)) return;
    setRemovingId(route.id);
    setError("");
    const res = await fetch(`/api/admin/routes?id=${encodeURIComponent(route.id)}`, { method: "DELETE" });
    setRemovingId(null);
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to remove route");
      return;
    }
    setRoutes((current) => current.filter((item) => item.id !== route.id));
  }

  async function editRouteInfo(route: RouteRow) {
    setError("");
    const response = await fetch(`/api/admin/routes/${encodeURIComponent(route.id)}/info`);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      setError(data?.error || "Could not load boarding and dropping details.");
      return;
    }
    setEditingInfo({
      id: route.id,
      source: route.source,
      destination: route.destination,
      pickupPoint: data.pickupPoint ?? "",
      dropPoint: data.dropPoint ?? "",
      pickupAddress: data.pickupAddress ?? "",
      pickupMapsUrl: data.pickupMapsUrl ?? "",
      dropAddress: data.dropAddress ?? "",
      dropMapsUrl: data.dropMapsUrl ?? "",
    });
  }

  async function saveRouteInfo(event: React.FormEvent) {
    event.preventDefault();
    if (!editingInfo) return;
    setSavingInfo(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/routes/${encodeURIComponent(editingInfo.id)}/info`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickupAddress: editingInfo.pickupAddress.trim() || null,
          pickupMapsUrl: editingInfo.pickupMapsUrl.trim() || null,
          dropAddress: editingInfo.dropAddress.trim() || null,
          dropMapsUrl: editingInfo.dropMapsUrl.trim() || null,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error || "Could not save route details.");
        return;
      }
      setEditingInfo(null);
    } catch {
      setError("Could not connect to the server. Try again.");
    } finally {
      setSavingInfo(false);
    }
  }

  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-bold mb-2">Manage Routes</h1>
      <p className="mb-6 max-w-2xl rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Routes are shared route definitions. To assign a route to your bus, open <a href="/admin/trips" className="font-semibold underline">Schedule Trips</a> and choose both the bus and this route.</p>

      <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow p-4 grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
        <input placeholder="Source city" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input placeholder="Destination city" value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input placeholder="Pickup point" value={form.pickupPoint} onChange={(e) => setForm({ ...form, pickupPoint: e.target.value })} className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input placeholder="Drop point" value={form.dropPoint} onChange={(e) => setForm({ ...form, dropPoint: e.target.value })} className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input type="number" placeholder="Distance (km)" value={form.distanceKm || ""} onChange={(e) => setForm({ ...form, distanceKm: Number(e.target.value) })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input type="number" placeholder="Duration (mins)" value={form.durationMins || ""} onChange={(e) => setForm({ ...form, durationMins: Number(e.target.value) })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <div className="min-w-0 md:col-span-2"><StopsEditor stops={form.stops} onChange={(stops) => setForm({ ...form, stops })} source={form.source} destination={form.destination} distanceKm={form.distanceKm} destinationSeatFare={form.destinationSeatFare} destinationSleeperFare={form.destinationSleeperFare} onDestinationSeatFareChange={(destinationSeatFare) => setForm({ ...form, destinationSeatFare })} onDestinationSleeperFareChange={(destinationSleeperFare) => setForm({ ...form, destinationSleeperFare })} /></div>
          <button disabled={loading} className="sticky bottom-0 z-10 min-h-11 bg-brand-600 hover:bg-brand-700 text-white rounded-lg px-4 py-2 md:static md:col-span-2">
          {loading ? "Adding..." : "Add Route"}
        </button>
      </form>

      {error && <p className="text-red-600 mb-4">{error}</p>}

      <div className="bg-white rounded-xl shadow divide-y">
        {routes.map((r) => (
          <div key={r.id}>
          <div className="p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="font-medium">{r.source} → {r.destination}</span>
              <div className="text-xs text-gray-500">
                {r.pickupPoint ? `Pickup: ${r.pickupPoint}` : "Pickup: default route start"}
                {" · "}
                {r.dropPoint ? `Drop: ${r.dropPoint}` : "Drop: default route end"}
              </div>
              <p className="text-xs text-gray-600">Stops: {r.stops.map((stop) => stop.name).join(" → ")}</p>
              <a href={`/admin/trips?routeId=${encodeURIComponent(r.id)}`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:text-brand-900">
                {r.scheduledTripCount} scheduled trip{r.scheduledTripCount === 1 ? "" : "s"} · View trips →
              </a>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-gray-500">
              <span>{r.distanceKm} km</span>
              <span>{r.durationMins} mins</span>
              <button type="button" onClick={() => void editRouteInfo(r)} className="min-h-11 rounded-lg border border-brand-200 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
                Boarding and drop details
              </button>
              <button type="button" onClick={() => { if (editingStopsId === r.id) setEditingStopsId(null); else openStopsEditor(r); }} className="min-h-11 rounded-lg border border-brand-200 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
                Edit stops
              </button>
              <button type="button" onClick={() => handleRemove(r)} disabled={removingId === r.id} className="min-h-11 rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">
                {removingId === r.id ? "Removing..." : "Remove"}
              </button>
            </div>
          </div>
          {editingStopsId === r.id && <div className="min-w-0 space-y-3 border-t bg-gray-50 p-4">
            <p className="text-sm text-gray-600">These stops are used by scheduled trips on this route. Save changes here to update their pickup and drop choices. Routes with existing bookings are locked to protect those bookings.</p>
            <label className="block max-w-xs text-sm font-medium">Route total distance (km)<input type="number" min="1" step="1" value={editingDistance} onChange={(event) => setEditingDistance(Number(event.target.value))} className="mt-1 min-h-11 w-full rounded border px-3 py-2" /></label>
            <StopsEditor stops={editingStops} onChange={setEditingStops} source={r.source} destination={r.destination} distanceKm={editingDistance} destinationSeatFare={editingDestinationSeatFare} destinationSleeperFare={editingDestinationSleeperFare} onDestinationSeatFareChange={setEditingDestinationSeatFare} onDestinationSleeperFareChange={setEditingDestinationSleeperFare} />
            <div className="sticky bottom-0 z-20 -mx-4 flex gap-2 border-t bg-white/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0"><button type="button" disabled={savingStops} onClick={() => void saveStops(r)} className="min-h-11 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{savingStops ? "Saving..." : "Save stops"}</button><button type="button" onClick={() => setEditingStopsId(null)} className="min-h-11 rounded-lg border px-4 py-2">Cancel</button></div>
          </div>}
          </div>
        ))}
        {routes.length === 0 && <p className="p-4 text-gray-400">No routes added yet.</p>}
      </div>
      {editingInfo && (
        <form onSubmit={saveRouteInfo} className="mt-6 grid min-w-0 gap-3 rounded-xl border border-brand-200 bg-white p-5 pb-24 shadow-sm md:grid-cols-2">
          <div className="sm:col-span-2">
            <h2 className="text-lg font-semibold text-gray-950">{editingInfo.source} → {editingInfo.destination}</h2>
            <p className="mt-1 text-sm text-gray-500">The pickup and drop names are managed on the route; add optional street addresses and Google Maps links here.</p>
          </div>
          <label className="text-sm font-medium text-gray-700">Pickup address<input value={editingInfo.pickupAddress} onChange={(event) => setEditingInfo({ ...editingInfo, pickupAddress: event.target.value })} maxLength={300} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" /></label>
          <label className="text-sm font-medium text-gray-700">Pickup Google Maps link<input type="url" value={editingInfo.pickupMapsUrl} onChange={(event) => setEditingInfo({ ...editingInfo, pickupMapsUrl: event.target.value })} maxLength={2048} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" placeholder="https://maps.google.com/..." /></label>
          <label className="text-sm font-medium text-gray-700">Drop address<input value={editingInfo.dropAddress} onChange={(event) => setEditingInfo({ ...editingInfo, dropAddress: event.target.value })} maxLength={300} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" /></label>
          <label className="text-sm font-medium text-gray-700">Drop Google Maps link<input type="url" value={editingInfo.dropMapsUrl} onChange={(event) => setEditingInfo({ ...editingInfo, dropMapsUrl: event.target.value })} maxLength={2048} className="mt-1 min-h-11 w-full rounded-lg border px-3 py-2" placeholder="https://maps.google.com/..." /></label>
          <div className="sticky bottom-0 z-20 -mx-5 flex gap-3 border-t bg-white/95 px-5 py-3 backdrop-blur md:static md:col-span-2 md:mx-0 md:border-0 md:bg-transparent md:p-0">
            <button type="submit" disabled={savingInfo} className="min-h-11 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{savingInfo ? "Saving..." : "Save route details"}</button>
            <button type="button" onClick={() => setEditingInfo(null)} className="min-h-11 rounded-lg border px-4 py-2 text-gray-700">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
