"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { titleCasePlace } from "@/lib/titleCase";

type PlaceType = "city" | "point";
type Suggestion = { type: PlaceType; name: string; city: string; upcomingTrips: number };
type SuggestionGroup = { label: "Cities" | "Pickup/drop points"; type: PlaceType; items: Suggestion[] };

function PlaceIcon({ type }: { type: PlaceType }) {
  return type === "city" ? (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M4 20V9l5 3V7l5 3V4h6v16H4Z" /><path strokeLinecap="round" d="M8 16h1m3 0h1m3 0h1" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z" /><circle cx="12" cy="9" r="2.2" /></svg>
  );
}

export default function PlaceAutocomplete({ name, typeName, placeholder, className, defaultValue = "", defaultType, required = false, label }: {
  name: string; typeName?: string; placeholder: string; className: string; defaultValue?: string; defaultType?: PlaceType; required?: boolean; label: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [selectedType, setSelectedType] = useState<PlaceType | undefined>(defaultType);
  const [groups, setGroups] = useState<SuggestionGroup[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const suggestions = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    if (value.trim().length < 2) {
      setGroups([]);
      setOpen(false);
      setActiveIndex(-1);
      return () => { current = false; controller.abort(); };
    }
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/places/suggest-v2?q=${encodeURIComponent(value)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json() as { groups?: SuggestionGroup[] };
        if (!current || controller.signal.aborted) return;
        const nextGroups = data.groups ?? [];
        setGroups(nextGroups);
        setOpen(nextGroups.some((group) => group.items.length > 0));
        setActiveIndex(-1);
      } catch (error) {
        if (current && !(error instanceof DOMException && error.name === "AbortError")) setGroups([]);
      }
    }, 250);
    return () => { current = false; window.clearTimeout(timer); controller.abort(); };
  }, [value]);

  function choose(suggestion: Suggestion) {
    setValue(titleCasePlace(suggestion.name));
    setSelectedType(suggestion.type);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (event.key === "ArrowDown" && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => index < 0 ? 0 : (index + 1) % suggestions.length);
      return;
    }
    if (event.key === "ArrowUp" && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => index <= 0 ? suggestions.length - 1 : index - 1);
      return;
    }
    if (event.key === "Enter" && open && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      choose(suggestions[activeIndex]);
    }
  }

  const listId = `${name}-place-suggestions`;
  return <div className="relative">
    <input name={name} aria-label={label} aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined} autoComplete="off" value={value} onChange={(event) => { setValue(event.target.value); setSelectedType(undefined); }} onFocus={() => { if (suggestions.length) setOpen(true); }} onBlur={() => window.setTimeout(() => setOpen(false), 120)} onKeyDown={handleKeyDown} placeholder={placeholder} required={required} className={className} />
    {typeName && selectedType && <input type="hidden" name={typeName} value={selectedType} />}
    {open && suggestions.length > 0 && <div id={listId} role="listbox" aria-label="Place suggestions" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-2xl border border-[#EAE5DD] bg-white p-2 shadow-[0_14px_38px_rgba(80,55,30,0.16)]">
      {groups.map((group) => group.items.length > 0 && <section key={group.type} aria-label={group.label}>
        <h2 className="flex items-center gap-2 px-2 pb-1 pt-2 text-xs font-bold uppercase tracking-wide text-[#77716A]"><PlaceIcon type={group.type} />{group.label}</h2>
        <ul>
          {group.items.map((suggestion) => {
            const index = suggestions.indexOf(suggestion);
            const active = index === activeIndex;
            return <li key={`${suggestion.type}-${suggestion.name}-${suggestion.city}`}><button id={`${listId}-${index}`} type="button" role="option" aria-selected={active} onMouseEnter={() => setActiveIndex(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)} className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-700 ${active ? "bg-[#FFF4E8]" : "hover:bg-[#FBF8F3]"}`}><span className="min-w-0"><span className="block break-words font-semibold text-[#242321]">{titleCasePlace(suggestion.name)}</span>{suggestion.type === "point" && <span className="block text-xs text-[#77716A]">{titleCasePlace(suggestion.city)}</span>}</span><span className="shrink-0 text-xs text-[#68645E]">{suggestion.upcomingTrips} trip{suggestion.upcomingTrips === 1 ? "" : "s"}</span></button></li>;
          })}
        </ul>
      </section>)}
    </div>}
  </div>;
}
