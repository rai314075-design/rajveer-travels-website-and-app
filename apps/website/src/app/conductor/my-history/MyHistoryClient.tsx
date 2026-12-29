"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

type Range = "today" | "week" | "month" | "year" | "lifetime";
type Summary = { tripsHandled: number; busesHandled: number; ticketsChecked: number; seatsBoarded: number; breakdown: { bucket: string; count: number }[] };
type Trip = { id: string; departureTime: string; busNumber: string; source: string; destination: string; ticketsChecked: number };
const ranges: { key: Range; label: string }[] = [{ key: "today", label: "Today" }, { key: "week", label: "This week" }, { key: "month", label: "This month" }, { key: "year", label: "This year" }, { key: "lifetime", label: "Lifetime" }];

function bucketLabel(value: string, range: Range) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...(range === "year" || range === "lifetime" ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" }) }).format(new Date(value));
}

export default function MyHistoryClient() {
  const router = useRouter();
  const params = useSearchParams();
  const rawRange = params.get("range");
  const range: Range = ranges.some((item) => item.key === rawRange) ? rawRange as Range : "month";
  const [summary, setSummary] = useState<Summary | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => { if (!ranges.some((item) => item.key === rawRange)) router.replace("/conductor/my-history?range=month"); }, [rawRange, router]);
  useEffect(() => {
    let active = true;
    setError(""); setSummary(null); setTrips([]); setCursor(null);
    Promise.all([
      fetch(`/api/conductor/history/summary?range=${range}`, { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load history."); return body as Summary; }),
      fetch(`/api/conductor/history/trips?range=${range}`, { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load history."); return body as { trips: Trip[]; nextCursor: string | null }; }),
    ]).then(([nextSummary, page]) => { if (active) { setSummary(nextSummary); setTrips(page.trips); setCursor(page.nextCursor); } }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load history."); });
    return () => { active = false; };
  }, [range]);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    try { const response = await fetch(`/api/conductor/history/trips?range=${range}&cursor=${encodeURIComponent(cursor)}`, { cache: "no-store" }); const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load more trips."); setTrips((current) => [...current, ...body.trips]); setCursor(body.nextCursor); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load more trips."); }
    finally { setLoadingMore(false); }
  }

  return <main className="mx-auto max-w-4xl space-y-5 bg-[#F8F7F3] px-4 py-6 text-[#242321] sm:px-8 sm:py-9">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold uppercase tracking-wider text-brand-700">Conductor</p><h1 className="font-serif text-3xl font-bold">My History</h1></div><Link href="/conductor/my-trips" className="inline-flex min-h-11 items-center rounded-full border border-[#E5DED4] bg-white px-4 text-sm font-semibold">Back to My Trips</Link></div>
    <nav aria-label="History period" className="flex flex-wrap gap-2">{ranges.map((item) => <button key={item.key} onClick={() => router.push(`/conductor/my-history?range=${item.key}`)} aria-pressed={range === item.key} className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${range === item.key ? "border-brand-700 bg-brand-700 text-white" : "border-[#E5DED4] bg-white text-[#514A43]"}`}>{item.label}</button>)}</nav>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    {summary && <>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[ ["Trips handled", summary.tripsHandled], ["Different buses", summary.busesHandled], ["Tickets checked", summary.ticketsChecked], ["Seats boarded", summary.seatsBoarded] ].map(([label, count]) => <div key={label} className="rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm"><p className="text-sm text-gray-600">{label}</p><p className="mt-1 text-2xl font-bold text-[#242321]">{count}</p></div>)}
      </section>
      {range !== "today" && summary.breakdown.length > 0 && <section className="mt-5 rounded-2xl border border-[#EAE5DD] bg-white p-4"><h2 className="mb-3 font-bold">Trips by {range === "year" || range === "lifetime" ? "month" : "day"}</h2><ul className="grid gap-2 sm:grid-cols-2">{summary.breakdown.map((item) => <li key={item.bucket} className="flex justify-between gap-3 rounded-xl bg-[#F8F7F3] px-3 py-2"><span>{bucketLabel(item.bucket, range)}</span><strong>{item.count}</strong></li>)}</ul></section>}
    </>}
    <section className="mt-6 space-y-3"><h2 className="text-xl font-bold">Trips</h2>{trips.map((trip) => <Link key={trip.id} href={`/conductor/my-trips/${encodeURIComponent(trip.id)}?history=1&range=${range}`} className="block rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm hover:border-brand-300"><div className="flex flex-wrap items-start justify-between gap-2"><strong className="break-words">{trip.source} → {trip.destination}</strong><span className="shrink-0 text-sm font-semibold">Bus {trip.busNumber}</span></div><p className="mt-2 text-sm text-gray-600">{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(new Date(trip.departureTime))} · {new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(new Date(trip.departureTime))}</p><p className="mt-1 text-sm text-gray-600">Tickets checked: {trip.ticketsChecked}</p></Link>)}
      {summary?.tripsHandled === 0 && trips.length === 0 && <p className="rounded-2xl border border-dashed border-[#E5DED4] bg-white p-6 text-center text-gray-600">No trips handled in this period</p>}
      {cursor && <button disabled={loadingMore} onClick={() => void loadMore()} className="min-h-11 rounded-lg border px-4 font-semibold disabled:opacity-50">{loadingMore ? "Loading…" : "Load more"}</button>}
    </section>
  </main>;
}
