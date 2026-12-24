"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatCheckingTime, getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";

type Trip = { id: string; departureTime: string; arrivalTime: string; status: string; bus: { busNumber: string }; route: { source: string; destination: string }; bookingCount: number };
type Response = { totalCount: number; today: string; trips: Trip[] };

function dateInIndia(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
}

function CheckingLabel({ departureTime }: { departureTime: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  const window = getCheckingWindow(departureTime);
  const state = getCheckingWindowState(window, now);
  if (state === "before" && window) return <>Ticket checking opens at {formatCheckingTime(window.opensAt)}</>;
  if (state === "open" && window) return <>Ticket checking is open - closes at {formatCheckingTime(window.closesAt)}</>;
  return <>Ticket checking is closed</>;
}

export default function MyTripsClient() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { fetch("/api/conductor/my-trips", { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load assigned trips."); setData(body); }).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load assigned trips.")); }, []);
  const groups = data ? {
    Upcoming: data.trips.filter((trip) => trip.status !== "COMPLETED" && dateInIndia(trip.departureTime) > data.today),
    Today: data.trips.filter((trip) => trip.status !== "COMPLETED" && dateInIndia(trip.departureTime) === data.today),
    Completed: data.trips.filter((trip) => trip.status === "COMPLETED" || new Date(trip.arrivalTime).getTime() < Date.now()),
  } : null;
  return <main className="mx-auto max-w-4xl p-4 sm:p-8">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold uppercase tracking-wider text-brand-700">Conductor</p><h1 className="text-3xl font-bold">My Trips</h1></div><Link href="/conductor/dashboard" className="rounded-lg border px-4 py-2 text-sm font-semibold">Boarding control</Link></div>
    {data && <div className="mb-5 rounded-xl bg-green-700 p-5 text-white"><p className="text-sm font-medium text-green-100">Assigned trips</p><p className="mt-1 text-3xl font-bold">{data.totalCount}</p></div>}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{error}</p>}
    {groups && Object.entries(groups).map(([title, trips]) => <section key={title} className="mb-6"><h2 className="mb-2 text-xl font-bold">{title} ({trips.length})</h2><div className="space-y-3">{trips.map((trip) => <Link key={trip.id} href={`/conductor/my-trips/${encodeURIComponent(trip.id)}`} className="block rounded-xl border bg-white p-4 shadow-sm hover:border-brand-300"><div className="flex flex-wrap justify-between gap-2"><strong>{trip.route.source} → {trip.route.destination}</strong><span className="text-sm font-semibold">Bus {trip.bus.busNumber}</span></div><p className="mt-2 text-sm text-gray-600">{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(new Date(trip.departureTime))} · {formatCheckingTime(trip.departureTime)}</p><p className="mt-1 text-sm text-gray-600">{trip.bookingCount} bookings · <CheckingLabel departureTime={trip.departureTime} /></p></Link>)}{trips.length === 0 && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500">No trips in this group.</p>}</div></section>)}
  </main>;
}
