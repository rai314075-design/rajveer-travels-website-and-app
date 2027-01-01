"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/formatDate";

type Resource = "overview" | "buses" | "trips" | "bookings" | "conductors" | "complaints" | "notifications";
type Admin = { id: string; name: string; email: string };
type Props = { adminId: string; admin: Admin; tab: string; backHref: string; overview: ReactNode };

const tabs: Array<{ key: string; label: string }> = [
  { key: "overview", label: "Overview" }, { key: "buses", label: "My Buses" }, { key: "trips", label: "My Trips" },
  { key: "bookings", label: "My Bookings" }, { key: "conductors", label: "My Conductors" }, { key: "complaints", label: "Complaints" }, { key: "notifications", label: "Notifications" },
];

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return Object.values(value).filter((item) => typeof item !== "object").join(" · ") || JSON.stringify(value);
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value)) return formatDateTime(value);
  return String(value);
}

export default function ViewAsAdminDashboard({ adminId, admin, tab, backHref, overview }: Props) {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resource = tab as Resource;
  useEffect(() => {
    if (!tabs.some((item) => item.key === resource) || resource === "overview") return;
    let active = true;
    setBusy(true); setError("");
    fetch(`/api/super-admin/admins/${encodeURIComponent(adminId)}/${resource}?page=1&pageSize=50`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not load this dashboard section.");
        return data;
      })
      .then((data) => { if (active) setItems(Array.isArray(data.items) ? data.items : []); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load this dashboard section."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [adminId, resource]);

  return <main className="min-w-0 space-y-5">
    <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="font-semibold text-amber-950">Viewing {admin.name}&apos;s dashboard <span className="font-normal text-amber-800">({admin.email})</span></p>
      <Link href={backHref} className="shrink-0 rounded-lg border border-amber-400 bg-white px-3 py-2 text-center text-sm font-semibold text-amber-900 hover:bg-amber-100">Back to Users / Roles</Link>
    </div>
    <nav aria-label="Secondary admin dashboard sections" className="flex gap-2 overflow-x-auto border-b pb-2">
      {tabs.map((item) => <Link key={item.key} href={`/super-admin/admins/${encodeURIComponent(adminId)}/dashboard?tab=${item.key}&back=${encodeURIComponent(backHref)}`} aria-current={tab === item.key ? "page" : undefined} className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${tab === item.key ? "bg-gray-950 text-white" : "bg-white text-gray-700 hover:bg-gray-100"}`}>{item.label}</Link>)}
    </nav>
    {tab === "overview" ? overview : <section className="min-w-0 overflow-hidden rounded-xl border bg-white">
      <h2 className="border-b px-4 py-3 text-lg font-semibold">{tabs.find((item) => item.key === tab)?.label ?? "Dashboard"}</h2>
      {busy ? <p className="p-5 text-sm text-gray-500">Loading…</p> : error ? <p role="alert" className="p-5 text-sm text-red-700">{error}</p> : items.length === 0 ? <p className="p-5 text-sm text-gray-500">No records for this section.</p> : <div className="divide-y">
        {items.map((item, index) => <article key={String(item.id ?? item._id ?? index)} className="grid min-w-0 gap-x-5 gap-y-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(item).filter(([key, value]) => !["id", "_id", "meta"].includes(key) && value !== null && typeof value !== "object" || (value && typeof value === "object" && !Array.isArray(value))).map(([key, value]) => <p key={key} className="min-w-0 break-words text-sm"><span className="font-medium capitalize text-gray-500">{key.replace(/([A-Z])/g, " $1")}: </span>{display(value)}</p>)}
        </article>)}
      </div>}
    </section>}
  </main>;
}
