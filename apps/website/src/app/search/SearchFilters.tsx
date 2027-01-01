"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { FilterOptions, FilterState } from "./SearchFilterDrawer";

const SearchFilterDrawer = dynamic(() => import("./SearchFilterDrawer").then((module) => module.SearchFilterDrawer), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-50 bg-black/40" aria-label="Loading filters" />,
});

export type FilterTrip = { id: string; fare: number; departureTime: string; arrivalTime?: string; availableSeats: number; bus: { operator: string; type: string; amenities: string[]; rating?: number | null } };
const empty: FilterState = { min: "", max: "", rating: "", ac: [], seatsType: [], operators: [], times: [], amenities: [], seats: false, sort: "departure" };
const windows = [{ id: "morning", label: "Morning (6–12)", start: 6, end: 12 }, { id: "afternoon", label: "Afternoon (12–18)", start: 12, end: 18 }, { id: "evening", label: "Evening (18–24)", start: 18, end: 24 }, { id: "night", label: "Night (0–6)", start: 0, end: 6 }];
const parseList = (value: string | null) => value?.split(",").filter(Boolean) ?? [];

export function SearchFilters<T extends FilterTrip>({ trips, children, emptyContent }: { trips: T[]; children: (trips: T[]) => React.ReactNode; emptyContent?: React.ReactNode }) {
  const router = useRouter(); const pathname = usePathname(); const params = useSearchParams();
  const read = (): FilterState => ({ ...empty, min: params.get("fmin") ?? "", max: params.get("fmax") ?? "", rating: params.get("frating") ?? "", ac: parseList(params.get("fac")), seatsType: parseList(params.get("fseatType")), operators: parseList(params.get("foperator")), times: parseList(params.get("ftime")), amenities: parseList(params.get("famenity")), seats: params.get("fseats") === "1", sort: params.get("sort") ?? "departure" });
  const [applied, setApplied] = useState<FilterState>(read); const [draft, setDraft] = useState<FilterState>(read); const [open, setOpen] = useState(false);
  const queryString = params.toString();
  useEffect(() => { const state = read(); setApplied(state); setDraft(state); }, [queryString]);
  const options = useMemo(() => {
    const types = [...new Set(trips.map(t => t.bus.type))];
    return { ac: [...new Set(types.map(t => t.startsWith("NON_AC") ? "Non-AC" : "AC"))], seatsType: [...new Set(types.map(t => t.endsWith("SLEEPER") ? "Sleeper" : "Seater"))], operators: [...new Set(trips.map(t => t.bus.operator))], amenities: [...new Set(trips.flatMap(t => t.bus.amenities))], hasRatings: trips.some(t => typeof t.bus.rating === "number" && Number.isFinite(t.bus.rating)) } satisfies FilterOptions;
  }, [trips]);
  const filtered = useMemo(() => trips.filter(t => {
    const price = t.fare >= (Number(applied.min) || 0) && (!applied.max || t.fare <= Number(applied.max));
    const ac = !applied.ac.length || applied.ac.includes(t.bus.type.startsWith("NON_AC") ? "Non-AC" : "AC");
    const seatType = !applied.seatsType.length || applied.seatsType.includes(t.bus.type.endsWith("SLEEPER") ? "Sleeper" : "Seater");
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date(t.departureTime)));
    const time = !applied.times.length || applied.times.some(id => { const w = windows.find(x => x.id === id)!; return hour >= w.start && hour < w.end; });
    return price && (!applied.rating || (typeof t.bus.rating === "number" && t.bus.rating >= Number(applied.rating))) && ac && seatType && (!applied.operators.length || applied.operators.includes(t.bus.operator)) && time && (!applied.amenities.length || applied.amenities.every(a => t.bus.amenities.includes(a))) && (!applied.seats || t.availableSeats > 0);
  }).sort((a, b) => applied.sort === "price-asc" ? a.fare - b.fare : applied.sort === "price-desc" ? b.fare - a.fare : applied.sort === "rating" ? (b.bus.rating ?? -1) - (a.bus.rating ?? -1) : applied.sort === "duration" ? (new Date(a.arrivalTime ?? a.departureTime).getTime() - new Date(a.departureTime).getTime()) - (new Date(b.arrivalTime ?? b.departureTime).getTime() - new Date(b.departureTime).getTime()) : new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()), [trips, applied]);
  const updateUrl = (state: FilterState) => { const next = new URLSearchParams(params.toString()); for (const key of ["fmin", "fmax", "frating", "fac", "fseatType", "foperator", "ftime", "famenity", "fseats", "sort"]) next.delete(key); if (state.min) next.set("fmin", state.min); if (state.max) next.set("fmax", state.max); if (state.rating) next.set("frating", state.rating); if (state.ac.length) next.set("fac", state.ac.join(",")); if (state.seatsType.length) next.set("fseatType", state.seatsType.join(",")); if (state.operators.length) next.set("foperator", state.operators.join(",")); if (state.times.length) next.set("ftime", state.times.join(",")); if (state.amenities.length) next.set("famenity", state.amenities.join(",")); if (state.seats) next.set("fseats", "1"); if (state.sort !== "departure") next.set("sort", state.sort); router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }); };
  const activeCount = applied.ac.length + applied.seatsType.length + applied.operators.length + applied.times.length + applied.amenities.length + Number(Boolean(applied.min || applied.max)) + Number(Boolean(applied.rating)) + Number(applied.seats);
  const remove = (kind: keyof FilterState, value?: string) => { const next = { ...applied }; if (kind === "min" || kind === "max") { next.min = ""; next.max = ""; } else if (kind === "rating") next.rating = ""; else if (kind === "seats") next.seats = false; else if (value && Array.isArray(next[kind])) { const selected = kind === "times" ? windows.find(w => w.label === value)?.id ?? value : value; (next[kind] as string[]) = (next[kind] as string[]).filter(x => x !== selected); } setApplied(next); setDraft(next); updateUrl(next); };
  const displayed = [ ...applied.ac.map(x => ["ac", x] as const), ...applied.seatsType.map(x => ["seatsType", x] as const), ...applied.operators.map(x => ["operators", x] as const), ...applied.times.map(x => ["times", windows.find(w => w.id === x)?.label ?? x] as const), ...applied.amenities.map(x => ["amenities", x] as const), ...(applied.min || applied.max ? [["min", `Price ₹${applied.min || 0}–${applied.max || "∞"}`] as const] : []), ...(applied.rating ? [["rating", `${applied.rating}+ rating`] as const] : []), ...(applied.seats ? [["seats", "Seats available"] as const] : []) ];
  return <>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><p aria-live="polite" className="rounded-full bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-800">Available Buses - {filtered.length} results</p><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => { setDraft(applied); setOpen(true); }} className="min-h-11 rounded-lg border px-4">Filters{activeCount ? <span className="ml-2 rounded-full bg-orange-600 px-2 py-0.5 text-xs text-white">{activeCount}</span> : null}</button><label className="flex items-center gap-2 text-sm">Sort<select value={applied.sort} onChange={e => { const next = { ...applied, sort: e.target.value }; setApplied(next); setDraft(next); updateUrl(next); }} className="min-h-11 max-w-[190px] rounded-lg border px-2"><option value="departure">Earliest departure</option><option value="price-asc">Price low to high</option><option value="price-desc">Price high to low</option>{options.hasRatings && <option value="rating">Highest rating</option>}<option value="duration">Shortest duration</option></select></label></div></div>
    {displayed.length > 0 && <div className="mb-4 flex flex-wrap gap-2">{displayed.map(([kind, value], i) => <button key={`${kind}-${value}-${i}`} type="button" onClick={() => remove(kind, typeof value === "string" && kind !== "min" && kind !== "seats" ? value : undefined)} className="rounded-full bg-gray-100 px-3 py-1 text-xs">{value} ×</button>)}</div>}
    {open && <SearchFilterDrawer trips={trips} options={options} draft={draft} setDraft={setDraft} onClose={() => setOpen(false)} onClear={() => { setDraft(empty); setApplied(empty); updateUrl(empty); setOpen(false); }} onApply={() => { setApplied(draft); updateUrl(draft); setOpen(false); }} />}
    {filtered.length === 0 ? trips.length ? <div className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-12 text-center"><p className="font-semibold text-gray-900">No buses match your filters</p><button type="button" onClick={() => { setApplied(empty); setDraft(empty); updateUrl(empty); }} className="mt-3 rounded-lg bg-orange-600 px-4 py-2 font-semibold text-white">Clear filters</button></div> : emptyContent : children(filtered)}
  </>;
}
