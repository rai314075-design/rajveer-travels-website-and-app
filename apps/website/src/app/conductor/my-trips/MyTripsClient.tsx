"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatCheckingTime, getCheckingWindow, getCheckingWindowState } from "@rajveer/shared";
import { uiCard, uiPage } from "@/lib/uiTheme";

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
  const [activeGroup, setActiveGroup] = useState<"Upcoming" | "Today" | "Completed">("Upcoming");
  useEffect(() => { fetch("/api/conductor/my-trips", { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Could not load assigned trips."); setData(body); }).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load assigned trips.")); }, []);
  const groups = data ? {
    Upcoming: data.trips.filter((trip) => trip.status !== "COMPLETED" && dateInIndia(trip.departureTime) > data.today),
    Today: data.trips.filter((trip) => trip.status !== "COMPLETED" && dateInIndia(trip.departureTime) === data.today),
    Completed: data.trips.filter((trip) => trip.status === "COMPLETED" || new Date(trip.arrivalTime).getTime() < Date.now()),
  } : null;
  return <main className={`${uiPage} mx-auto max-w-4xl space-y-5 bg-[#F8F7F3] px-4 py-6 sm:px-8 sm:py-9`}>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold uppercase tracking-wider text-brand-700">Conductor</p><h1 className="font-serif text-3xl font-bold text-[#242321]">My Trips</h1></div><Link href="/conductor/dashboard" className="inline-flex min-h-11 items-center rounded-full border border-[#E5DED4] bg-white px-4 text-sm font-semibold text-[#514A43]">Boarding control</Link></div>
    {data && <div className={`${uiCard} p-5`}><p className="text-sm font-medium text-gray-600">Assigned trips</p><p className="mt-1 text-3xl font-bold text-[#242321]">{data.totalCount}</p></div>}
    {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>}
    {groups && <><nav aria-label="Trip status" className="flex flex-wrap gap-2">{(Object.keys(groups) as Array<keyof typeof groups>).map((title) => <button key={title} type="button" onClick={() => setActiveGroup(title)} aria-pressed={activeGroup === title} className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${activeGroup === title ? "border-brand-700 bg-brand-700 text-white" : "border-[#E5DED4] bg-white text-[#514A43]"}`}>{title} ({groups[title].length})</button>)}</nav><section className="rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5"><div className="space-y-3">{groups[activeGroup].map((trip) => <Link key={trip.id} href={`/conductor/my-trips/${encodeURIComponent(trip.id)}`} className="block rounded-xl border border-[#EAE5DD] bg-white p-4 transition hover:border-brand-300 hover:shadow-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{trip.route.source} → {trip.route.destination}</strong><span className="text-sm font-semibold">Bus {trip.bus.busNumber}</span></div><p className="mt-2 text-sm text-gray-600">{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(new Date(trip.departureTime))} · {formatCheckingTime(trip.departureTime)}</p><p className="mt-1 text-sm text-gray-600">{trip.bookingCount} bookings · <CheckingLabel departureTime={trip.departureTime} /></p></Link>)}{groups[activeGroup].length === 0 && <p className="rounded-xl border border-dashed border-[#E5DED4] bg-[#FBFAF8] p-5 text-sm text-gray-500">No trips in this group.</p>}</div></section></>}
  </main>;
}
