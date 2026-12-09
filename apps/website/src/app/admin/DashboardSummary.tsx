"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Summary = {
  busesListed: number; routes: number; scheduledTrips: number; confirmedBookings: number;
  cancelledTickets: number; cancelledByPassenger: number; cancelledByAdmin: number;
  cancellationRate: number; refundsPending: { count: number; amount: number };
  cancelledSeries: { label: string; count: number }[];
};

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export default function DashboardSummary() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const today = isoDate(new Date());
  const defaultFrom = isoDate(new Date(Date.now() - 29 * 86400000));
  const [preset, setPreset] = useState(params.get("from") ? "custom" : "30");
  const [from, setFrom] = useState(params.get("from") ?? defaultFrom);
  const [to, setTo] = useState(params.get("to") ?? today);
  const [showPastCollection, setShowPastCollection] = useState(false);
  const query = useQuery<Summary>({
    queryKey: ["admin-dashboard-summary", from, to],
    enabled: showPastCollection,
    queryFn: async () => {
      const response = await fetch(`/api/admin/dashboard/summary?from=${from}&to=${to}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load dashboard summary");
      return data;
    },
  });
  const range = useMemo(() => `from=${from}&to=${to}`, [from, to]);
  function apply(nextFrom: string, nextTo: string, nextPreset: string) {
    setFrom(nextFrom); setTo(nextTo); setPreset(nextPreset);
    router.replace(`${pathname}?from=${nextFrom}&to=${nextTo}`);
  }
  const card = (label: string, value: React.ReactNode, href: string, accent: string) => (
    <a href={`${href}${href.includes("?") ? "&" : "?"}${range}`} className={`rounded-xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md ${accent}`}>
      <p className="text-3xl font-bold text-gray-950">{value}</p>
      <p className="mt-1 text-sm text-gray-500">{label}</p>
    </a>
  );
  return (
    <section className="space-y-4">
      <button
        type="button"
        aria-expanded={showPastCollection}
        aria-controls="admin-past-collection"
        onClick={() => setShowPastCollection((visible) => !visible)}
        className="flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white p-4 text-left font-semibold text-gray-900 shadow-sm hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        <span>Past Collection</span>
        <span aria-hidden="true" className="text-xl text-brand-700">{showPastCollection ? "−" : "+"}</span>
      </button>
      <div id="admin-past-collection" hidden={!showPastCollection} className="space-y-4">
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
          <label className="text-sm font-medium text-gray-700">Date range
            <select value={preset} onChange={(e) => {
              const value = e.target.value;
              const days = value === "7" ? 6 : value === "90" ? 89 : 29;
              if (value !== "custom") apply(isoDate(new Date(Date.now() - days * 86400000)), today, value);
              else setPreset(value);
            }} className="ml-2 rounded-lg border border-gray-300 px-3 py-2">
              <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="custom">Custom</option>
            </select>
          </label>
          {preset === "custom" && <><label className="text-sm text-gray-700">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-2 rounded-lg border border-gray-300 px-2 py-2" /></label><label className="text-sm text-gray-700">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-2 rounded-lg border border-gray-300 px-2 py-2" /></label><button onClick={() => router.replace(`${pathname}?from=${from}&to=${to}`)} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Apply</button></>}
        </div>
        {query.isLoading && <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-gray-200" />)}</div>}
        {query.isError && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Unable to load dashboard summary. <button onClick={() => void query.refetch()} className="font-semibold underline">Retry</button></div>}
        {query.data && <><div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {card("Buses listed", query.data.busesListed, "/admin/buses", "border-brand-200 bg-brand-50")}
          {card("Routes", query.data.routes, "/admin/routes", "border-violet-200 bg-violet-50")}
          {card("Scheduled trips", query.data.scheduledTrips, "/admin/trips", "border-amber-200 bg-amber-50")}
          {card("Confirmed bookings", query.data.confirmedBookings, "/admin/bookings", "border-emerald-200 bg-emerald-50")}
        </div>
        {query.data.cancelledTickets === 0
          ? <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                <p className="text-3xl font-bold text-slate-900">0</p>
                <p className="mt-1 text-sm text-gray-500">No cancellations in this period</p>
              </div>
            </div>
          : <div className="rounded-xl border border-red-200 bg-red-50 p-4">
            <div className="grid gap-4 lg:grid-cols-[180px_1fr_260px] lg:items-center">
            <a href={`/admin/bookings?status=CANCELLED&${range}`}><p className="text-3xl font-bold text-red-700">{query.data.cancelledTickets}</p><p className="text-sm text-red-800">Cancelled tickets</p><p className="text-xs text-red-700">Rate {query.data.cancellationRate}%</p></a>
            <ResponsiveContainer width="100%" height={100}><BarChart data={query.data.cancelledSeries}><XAxis dataKey="label" hide /><YAxis allowDecimals={false} width={24} /><Tooltip /><Bar dataKey="count" fill="#b91c1c" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
            <div className="space-y-1 text-sm text-red-900"><p>Passenger: {query.data.cancelledByPassenger}</p><p>Admin: {query.data.cancelledByAdmin}</p><p>Refunds pending: {query.data.refundsPending.count} · ₹{query.data.refundsPending.amount.toLocaleString("en-IN")}</p></div>
            </div>
          </div>}
        </>}
      </div>
    </section>
  );
}
