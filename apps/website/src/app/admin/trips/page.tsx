"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDate, formatDateTime } from "@/lib/formatDate";
import {
  TRIP_JOURNEY_TRANSITIONS,
  TripJourneyStatusesResponseSchema,
  type TripJourneyStatus,
} from "@rajveer/shared";
import TripConductorAssignment from "./TripConductorAssignment";
import { getTripDeletionReason } from "@/lib/tripDeleteRules";

type Bus = { id: string; busNumber: string; ownerPhone?: string | null };
type RouteRow = { id: string; source: string; destination: string; pickupPoint?: string | null; dropPoint?: string | null };
type Vehicle = { id: string; name: string; totalDecks: number; seatTemplates?: unknown[] };
type Trip = {
  id: string;
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  fare: string;
  bus: Bus;
  route: RouteRow;
};

function getTripRequestError(value: unknown): string {
  if (!value || typeof value !== "object") return "The server rejected the trip. Check the selected bus, route, layout, date, times, and fare.";
  const error = (value as { error?: unknown }).error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const details = error as { formErrors?: unknown; fieldErrors?: Record<string, unknown> };
    const fieldMessages = Object.entries(details.fieldErrors ?? {}).flatMap(([field, messages]) =>
      Array.isArray(messages) ? messages.filter((message): message is string => typeof message === "string").map((message) => `${field}: ${message}`) : [],
    );
    const formMessages = Array.isArray(details.formErrors)
      ? details.formErrors.filter((message): message is string => typeof message === "string")
      : [];
    if (fieldMessages.length || formMessages.length) return [...fieldMessages, ...formMessages].join(" ");
  }
  return "The server rejected the trip. Check the selected bus, route, layout, date, times, and fare.";
}

export default function AdminTripsPage() {
  const searchParams = useSearchParams();
  const routeIdFilter = searchParams.get("routeId");
  const queryClient = useQueryClient();
  const [buses, setBuses] = useState<Bus[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [form, setForm] = useState({
    busId: "",
    routeId: "",
    vehicleId: "",
    travelDate: "",
    departureTime: "",
    arrivalTime: "",
    fare: "",
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const { data: trips = [] } = useQuery<Trip[]>({
    queryKey: ["admin-trips"],
    queryFn: async () => {
      const res = await fetch("/api/admin/trips");
      if (!res.ok) throw new Error("Failed to load trips");
      return res.json();
    },
    staleTime: 60 * 1000,
  });
  const journeyStatusesQuery = useQuery({
    queryKey: ["admin-trip-journey-statuses"],
    queryFn: async () => {
      const response = await fetch("/api/admin/trips/statuses");
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error("Failed to load trip journey statuses");
      return TripJourneyStatusesResponseSchema.parse(body);
    },
    staleTime: 30 * 1000,
  });
  const journeyStatusByTrip = new Map((journeyStatusesQuery.data?.items ?? []).map((item) => [item.tripId, item.status]));

  const selectedBus = buses.find((bus) => bus.id === form.busId);
  const matchingLayouts = selectedBus
    ? vehicles.filter((vehicle) => vehicle.name.trim().toLowerCase() === selectedBus.busNumber.trim().toLowerCase())
    : [];
  const visibleTrips = routeIdFilter ? trips.filter((trip) => trip.route.id === routeIdFilter) : trips;
  const filteredRoute = routes.find((route) => route.id === routeIdFilter);
  const todayDate = new Date();
  const minTravelDate = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, "0")}-${String(todayDate.getDate()).padStart(2, "0")}`;

  async function loadAll() {
    const [busesRes, routesRes, vehiclesRes] = await Promise.all([
      fetch("/api/admin/buses"),
      fetch("/api/admin/routes"),
      fetch("/api/vehicles"),
    ]);
    setBuses(await busesRes.json());
    setRoutes(await routesRes.json());
    setVehicles(await vehiclesRes.json());
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const fare = Number(form.fare);
      if (!Number.isFinite(fare) || fare <= 0) {
        setError("Enter a fare greater than zero.");
        return;
      }
      const res = await fetch("/api/admin/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          fare,
          baseFare: fare,
          departureTime: `${form.travelDate}T${form.departureTime}:00`,
          arrivalTime: `${form.travelDate}T${form.arrivalTime}:00`,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(getTripRequestError(data));
        return;
      }
      setForm({ busId: "", routeId: "", vehicleId: "", travelDate: "", departureTime: "", arrivalTime: "", fare: "" });
      await queryClient.invalidateQueries({ queryKey: ["admin-trips"] });
      setSuccess("Trip scheduled successfully. It is now available for booking if its departure is in the future and seats remain available.");
    } catch (cause) {
      setError(cause instanceof Error ? `Could not reach the server: ${cause.message}` : "Could not reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const deleteMutation = useMutation({
    mutationFn: async (tripId: string) => {
      const res = await fetch(`/api/trips/${tripId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to delete trip");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-trips"] });
    },
    onError: (error) => {
      setError(error instanceof Error ? error.message : "Failed to delete trip");
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ tripId, status }: { tripId: string; status: TripJourneyStatus }) => {
      const response = await fetch(`/api/admin/trips/${encodeURIComponent(tripId)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Failed to update journey status");
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-trip-journey-statuses"] });
    },
    onError: (updateError) => {
      setError(updateError instanceof Error ? updateError.message : "Failed to update journey status");
    },
  });

  function confirmDeleteTrip(trip: Trip) {
    const confirmed = window.confirm(
      `Delete the trip ${trip.bus.busNumber}: ${trip.route.source} to ${trip.route.destination} on ${formatDate(trip.travelDate)}? Trips with booking or conductor history will be hidden from schedules while that history remains available. Trips with no preserved history will be permanently removed.`
    );
    if (!confirmed) return;

    setError("");
    deleteMutation.mutate(trip.id);
  }

  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-bold mb-2">Schedule Trips</h1>
      <p className="mb-6 max-w-2xl rounded-lg bg-blue-50 p-3 text-sm text-blue-900">This is where a route becomes connected to a specific bus. Choose the bus, route, and matching seat layout before scheduling.</p>
      {filteredRoute && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-900"><span>Showing trips for <strong>{filteredRoute.source} → {filteredRoute.destination}</strong></span><a href="/admin/trips" className="font-semibold underline">Show all trips</a></div>}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow p-4 grid grid-cols-1 md:grid-cols-2 gap-3 mb-8">
        <select value={form.busId} onChange={(e) => setForm({ ...form, busId: e.target.value, vehicleId: "" })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2">
          <option value="">Select bus</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>{b.busNumber}</option>
          ))}
        </select>
        <select value={form.routeId} onChange={(e) => setForm({ ...form, routeId: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2">
          <option value="">Select route</option>
          {routes.map((r) => (
            <option key={r.id} value={r.id}>{r.source} → {r.destination}</option>
          ))}
        </select>
        <div>
          <select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })} required disabled={!selectedBus || matchingLayouts.length === 0} className="min-h-11 w-full min-w-0 border rounded-lg px-3 py-2 disabled:bg-gray-100">
            <option value="">{selectedBus ? "Select this bus's seat layout" : "Select a bus first"}</option>
            {matchingLayouts.map((vehicle) => (
              <option key={vehicle.id} value={vehicle.id}>
                {vehicle.name} · {vehicle.seatTemplates?.length || 0} seats · {vehicle.totalDecks} deck{vehicle.totalDecks > 1 ? "s" : ""}
              </option>
            ))}
          </select>
          {selectedBus && matchingLayouts.length === 0 ? (
            <a href={`/admin/bus/create?busNumber=${encodeURIComponent(selectedBus.busNumber)}`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:text-brand-900">No layout saved for {selectedBus.busNumber}. Create its layout first.</a>
          ) : selectedBus ? (
            <p className="mt-1 text-xs text-green-700">Showing layouts saved for {selectedBus.busNumber} only.</p>
          ) : (
            <a href="/admin/bus/create" className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:text-brand-900">Create a layout for a bus</a>
          )}
        </div>
        <input type="date" min={minTravelDate} value={form.travelDate} onChange={(e) => setForm({ ...form, travelDate: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input type="time" placeholder="Departure" value={form.departureTime} onChange={(e) => setForm({ ...form, departureTime: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input type="time" placeholder="Arrival" value={form.arrivalTime} onChange={(e) => setForm({ ...form, arrivalTime: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <input type="number" placeholder="Base fare per seat (₹)" value={form.fare} onChange={(e) => setForm({ ...form, fare: e.target.value })} required className="min-h-11 min-w-0 border rounded-lg px-3 py-2" />
        <button disabled={loading} className="sticky bottom-0 z-10 min-h-11 bg-brand-600 hover:bg-brand-700 text-white rounded-lg px-4 py-2 md:static md:col-span-2">
          {loading ? "Scheduling..." : "Schedule Trip"}
        </button>
      </form>

      {error && <p role="alert" className="text-red-600 mb-4">{error}</p>}
      {success && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{success}</p>}
      {journeyStatusesQuery.isError && <p className="mb-4 text-red-600">{journeyStatusesQuery.error.message}</p>}

      <div className="bg-white rounded-xl shadow divide-y">
        {visibleTrips.map((t) => {
          const journeyStatus = journeyStatusByTrip.get(t.id) ?? "UPCOMING";
          const nextStatuses = TRIP_JOURNEY_TRANSITIONS[journeyStatus as TripJourneyStatus];
          return (
          <div key={t.id} className="min-w-0 p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="min-w-0 break-words font-medium">{t.bus.busNumber} — {t.route.source} → {t.route.destination}</span>
            <span className="text-gray-500">{formatDate(t.travelDate)}</span>
            {new Date(t.departureTime).getTime() < Date.now() && <span className="rounded-full bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600">Past trip</span>}
            <span className="text-gray-500">{formatDateTime(t.departureTime)}</span>
            <span className="font-semibold text-brand-700">Base fare ₹{t.fare}</span>
            <label className="flex items-center gap-2">
              <span className="text-gray-500">Journey</span>
              <select
                aria-label={`Journey status for bus ${t.bus.busNumber}`}
                value={journeyStatus}
                disabled={statusMutation.isPending || journeyStatusesQuery.isPending || journeyStatusesQuery.isError || nextStatuses.length === 0}
                onChange={(event) => {
                  const status = event.target.value as TripJourneyStatus;
                  if (status === "COMPLETED" && !window.confirm(`Mark ${t.bus.busNumber} as completed?`)) return;
                  statusMutation.mutate({ tripId: t.id, status });
                }}
                className="min-h-11 rounded-lg border border-gray-300 px-3 py-2 text-xs"
              >
                <option value={journeyStatus}>{journeyStatus.replace(/_/g, " ")}</option>
                {nextStatuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}
              </select>
            </label>
            <a href={`/admin/trips/${encodeURIComponent(t.id)}/occupancy`} className="inline-flex min-h-11 items-center rounded-lg border border-brand-200 px-3 py-2 font-medium text-brand-700 hover:bg-brand-50">Seat occupancy</a>
            <TripConductorAssignment tripId={t.id} />
            <a href={`/admin/routes?editStops=${encodeURIComponent(t.route.id)}`} className="inline-flex min-h-11 items-center rounded-lg border border-brand-200 px-3 py-2 font-medium text-brand-700 hover:bg-brand-50">Manage stops</a>
            <button
              type="button"
              onClick={() => confirmDeleteTrip(t)}
              disabled={deleteMutation.isPending || Boolean(getTripDeletionReason(new Date(t.arrivalTime)))}
              title={getTripDeletionReason(new Date(t.arrivalTime)) ?? undefined}
              className="min-h-11 rounded-full border border-red-200 px-4 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </button>
            {getTripDeletionReason(new Date(t.arrivalTime)) && <span className="basis-full text-xs text-[#68645E]">{getTripDeletionReason(new Date(t.arrivalTime))}</span>}
          </div>
          );
        })}
        {visibleTrips.length === 0 && <p className="p-4 text-gray-400">{filteredRoute ? `No trips are scheduled for ${filteredRoute.source} → ${filteredRoute.destination}.` : "No trips scheduled yet."}</p>}
      </div>

    </div>
  );
}
