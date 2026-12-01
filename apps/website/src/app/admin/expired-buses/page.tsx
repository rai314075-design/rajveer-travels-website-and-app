"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type ExpiredBus = {
  tripId: string;
  busNumber: string;
  operator: string;
  route: { source: string; destination: string };
  departureTime: string;
  totalSeats: number;
  seatsSold: number;
  totalRevenue: number;
};

export default function ExpiredBusesPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery<{ buses: ExpiredBus[] }>({
    queryKey: ["admin-expired-buses"],
    queryFn: async () => {
      const response = await fetch("/api/admin/expired-buses", { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load expired buses");
      return response.json();
    },
    staleTime: 30_000,
  });
  const deleteMutation = useMutation({
    mutationFn: async (trip: ExpiredBus) => {
      const response = await fetch(`/api/trips/${trip.tripId}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Unable to delete expired trip");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-expired-buses"] });
    },
  });

  const buses = data?.buses ?? [];
  function deleteExpiredTrip(bus: ExpiredBus) {
    if (!window.confirm(`Permanently delete the expired ${bus.busNumber} trip from ${bus.route.source} to ${bus.route.destination}? This cannot be undone.`)) return;
    deleteMutation.mutate(bus);
  }

  return (
    <div className="space-y-6">
      <header className="rounded-2xl bg-gray-950 px-6 py-7 text-white">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-orange-300">Fleet history</p>
        <h1 className="mt-2 text-3xl font-bold">Expired Buses</h1>
        <p className="mt-1 text-sm text-gray-300">Trips are considered expired when their departure time is before the current time. Trips with booking history cannot be permanently deleted.</p>
      </header>
      <section className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
        {isLoading && <p className="p-5 text-sm text-gray-500">Loading expired buses...</p>}
        {error && <p className="p-5 text-sm text-red-700">{error instanceof Error ? error.message : "Unable to load expired buses"}</p>}
        {!isLoading && !error && (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr><th className="px-5 py-3">Bus</th><th className="px-5 py-3">Route</th><th className="px-5 py-3">Departure</th><th className="px-5 py-3">Seats sold</th><th className="px-5 py-3">Revenue</th><th className="px-5 py-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y">
              {buses.map((bus) => (
                <tr key={bus.tripId}>
                  <td className="px-5 py-4"><p className="font-semibold">{bus.busNumber}</p><p className="text-xs text-gray-500">{bus.operator}</p></td>
                  <td className="px-5 py-4">{bus.route.source} → {bus.route.destination}</td>
                  <td className="px-5 py-4">{new Date(bus.departureTime).toLocaleString()}</td>
                  <td className="px-5 py-4">{bus.seatsSold} / {bus.totalSeats}</td>
                  <td className="px-5 py-4 font-semibold text-brand-700">₹{bus.totalRevenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteExpiredTrip(bus)}
                      className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Delete trip
                    </button>
                    {deleteMutation.isError && deleteMutation.variables?.tripId === bus.tripId ? (
                      <p className="mt-1 max-w-xs text-xs text-red-700">{deleteMutation.error instanceof Error ? deleteMutation.error.message : "Unable to delete expired trip"}</p>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!isLoading && !error && buses.length === 0 && <p className="p-8 text-center text-sm text-gray-500">No expired buses.</p>}
      </section>
    </div>
  );
}
