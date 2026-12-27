"use client";

import { useEffect, useState } from "react";

type Suggestion = { type: "city" | "point"; name: string; city: string; slug: string };

export default function PlaceAutocomplete({ name, placeholder, className, defaultValue = "", required = false, label }: {
  name: string; placeholder: string; className: string; defaultValue?: string; required?: boolean; label: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [results, setResults] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!value.trim()) { setResults([]); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/places/suggest?q=${encodeURIComponent(value)}`, { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json() as { results?: Suggestion[] };
        setResults(data.results ?? []); setOpen(true);
      } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setResults([]); }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value]);
  return <div className="relative">
    <input name={name} aria-label={label} autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} onFocus={() => results.length && setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 120)} placeholder={placeholder} required={required} className={className} />
    {open && results.length > 0 && <ul role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-xl">{results.map((result, index) => <li key={`${result.type}-${result.slug}-${result.city}-${index}`}><button type="button" role="option" aria-selected="false" onMouseDown={(event) => event.preventDefault()} onClick={() => { setValue(result.type === "point" ? result.name : result.city); setOpen(false); }} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-orange-50"><span className="font-medium text-gray-900">{result.name}</span><span className="shrink-0 text-xs text-gray-500">{result.type === "point" ? `Pickup/drop · ${result.city}` : "City"}</span></button></li>)}</ul>}
  </div>;
}
