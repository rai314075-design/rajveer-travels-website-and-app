"use client";

import type { Dispatch, SetStateAction } from "react";
import type { FilterTrip } from "./SearchFilters";

export type FilterState = { min: string; max: string; rating: string; ac: string[]; seatsType: string[]; operators: string[]; times: string[]; amenities: string[]; seats: boolean; sort: string };
export type FilterOptions = { ac: string[]; seatsType: string[]; operators: string[]; amenities: string[]; hasRatings: boolean };

const windows = [{ id: "morning", label: "Morning (6–12)", start: 6, end: 12 }, { id: "afternoon", label: "Afternoon (12–18)", start: 12, end: 18 }, { id: "evening", label: "Evening (18–24)", start: 18, end: 24 }, { id: "night", label: "Night (0–6)", start: 0, end: 6 }];
type FilterKey = "ac" | "seatsType" | "operators" | "times" | "amenities";

export function SearchFilterDrawer({ trips, options, draft, setDraft, onClose, onClear, onApply }: {
  trips: FilterTrip[];
  options: FilterOptions;
  draft: FilterState;
  setDraft: Dispatch<SetStateAction<FilterState>>;
  onClose: () => void;
  onClear: () => void;
  onApply: () => void;
}) {
  const priceValues = [...new Set(trips.map((trip) => trip.fare))].sort((a, b) => a - b);
  const count = (key: FilterKey, value: string) => trips.filter((trip) => key === "ac"
    ? (trip.bus.type.startsWith("NON_AC") ? "Non-AC" : "AC") === value
    : key === "seatsType"
      ? (trip.bus.type.endsWith("SLEEPER") ? "Sleeper" : "Seater") === value
      : key === "operators"
        ? trip.bus.operator === value
        : key === "amenities"
          ? trip.bus.amenities.includes(value)
          : (() => { const window = windows.find((item) => item.id === value)!; const hour = new Date(trip.departureTime).getHours(); return hour >= window.start && hour < window.end; })()).length;
  const choices = (title: string, key: FilterKey, values: string[], label: (value: string) => string = (value) => value) => values.length ? <fieldset className="space-y-2"><legend className="mb-2 font-semibold">{title}</legend>{values.map((value) => <label key={value} className="flex min-h-8 items-center gap-2 text-sm"><input type="checkbox" checked={draft[key].includes(value)} onChange={() => setDraft((state) => ({ ...state, [key]: state[key].includes(value) ? state[key].filter((item) => item !== value) : [...state[key], value] }))} />{label(value)} <span className="text-gray-500">({count(key, value)})</span></label>)}</fieldset> : null;
  const shownCount = trips.filter((trip) => trip.fare >= (Number(draft.min) || 0)
    && (!draft.max || trip.fare <= Number(draft.max))
    && (!draft.rating || (typeof trip.bus.rating === "number" && trip.bus.rating >= Number(draft.rating)))
    && (!draft.ac.length || draft.ac.includes(trip.bus.type.startsWith("NON_AC") ? "Non-AC" : "AC"))
    && (!draft.seatsType.length || draft.seatsType.includes(trip.bus.type.endsWith("SLEEPER") ? "Sleeper" : "Seater"))
    && (!draft.operators.length || draft.operators.includes(trip.bus.operator))
    && (!draft.seats || trip.availableSeats > 0)
    && (!draft.times.length || draft.times.some((id) => { const window = windows.find((item) => item.id === id)!; const hour = new Date(trip.departureTime).getHours(); return hour >= window.start && hour < window.end; }))
    && (!draft.amenities.length || draft.amenities.every((amenity) => trip.bus.amenities.includes(amenity)))).length;

  return <div className="fixed inset-0 z-50 bg-black/40" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label="Bus filters" onClick={(event) => event.stopPropagation()} className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-2xl bg-white p-5 pb-24 shadow-xl md:inset-y-0 md:left-auto md:right-0 md:w-[420px] md:rounded-none md:pb-24">
      <div className="mb-5 flex justify-between"><h2 className="text-xl font-bold">Filters</h2><button type="button" onClick={onClose} aria-label="Close filters">×</button></div>
      <div className="space-y-5">
        {priceValues.length > 0 && <fieldset><legend className="mb-2 font-semibold">Price</legend><p className="mb-2 text-xs text-gray-500">Prices in results: ₹{priceValues[0]}–₹{priceValues.at(-1)}</p><div className="flex min-w-0 gap-2"><input aria-label="Minimum price" type="number" placeholder="Min" value={draft.min} onChange={(event) => setDraft((state) => ({ ...state, min: event.target.value }))} className="min-w-0 flex-1 rounded border p-2"/><input aria-label="Maximum price" type="number" placeholder="Max" value={draft.max} onChange={(event) => setDraft((state) => ({ ...state, max: event.target.value }))} className="min-w-0 flex-1 rounded border p-2"/></div></fieldset>}
        {choices("Bus type", "ac", options.ac)}{choices("Seat type", "seatsType", options.seatsType)}{choices("Bus operator", "operators", options.operators)}{choices("Departure time", "times", windows.map((window) => window.id), (id) => windows.find((window) => window.id === id)!.label)}{choices("Amenities", "amenities", options.amenities)}
        {options.hasRatings && <fieldset className="space-y-2"><legend className="mb-2 font-semibold">Rating</legend>{["4", "3"].map((threshold) => <label key={threshold} className="flex min-h-8 items-center gap-2 text-sm"><input type="radio" name="minimum-rating" checked={draft.rating === threshold} onChange={() => setDraft((state) => ({ ...state, rating: threshold }))}/>{threshold}+ ({trips.filter((trip) => typeof trip.bus.rating === "number" && trip.bus.rating >= Number(threshold)).length})</label>)}</fieldset>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.seats} onChange={(event) => setDraft((state) => ({ ...state, seats: event.target.checked }))}/>Only show buses with seats available</label>
      </div>
      <div className="fixed inset-x-0 bottom-0 flex gap-2 border-t bg-white p-4 md:absolute"><button type="button" onClick={onClear} className="min-h-11 flex-1 rounded-lg border">Clear all</button><button type="button" onClick={onApply} className="min-h-11 flex-1 rounded-lg bg-orange-600 font-semibold text-white">Apply · Show {shownCount} buses</button></div>
    </section>
  </div>;
}
