"use client";

import { useEffect, useState } from "react";
import TravelHeroArtwork from "@/components/TravelHeroArtwork";

const scenes = [
  { title: "A new road awaits", sky: "#DCEAE7", sun: "#F2C77E", hillBack: "#A6C3A0", hillFront: "#698D72", road: "#F7EBD7", place: "HILLSIDE ROUTES" },
  { title: "Take the scenic way", sky: "#DCE9F3", sun: "#F1C87B", hillBack: "#95B8B8", hillFront: "#557E7B", road: "#F8E9D5", place: "MOUNTAIN JOURNEYS" },
  { title: "Make room for a getaway", sky: "#F4E4D6", sun: "#EBAF74", hillBack: "#D3A17D", hillFront: "#8A7469", road: "#FAF0E2", place: "COASTAL ROUTES" },
  { title: "Your next stop is closer", sky: "#E6E2EF", sun: "#F3C889", hillBack: "#A9A6B9", hillFront: "#71798A", road: "#F7EBD7", place: "CITY TO CITY" },
];

function TravelScene({ index }: { index: number }) {
  const scene = scenes[index];
  return (
    <div className="relative min-h-[300px] overflow-hidden rounded-2xl sm:min-h-[380px] lg:min-h-[420px]" style={{ backgroundColor: scene.sky }} role="img" aria-label={scene.title}>
      <div className="absolute right-10 top-6 h-24 w-24 rounded-full sm:right-16 sm:top-8 sm:h-32 sm:w-32" style={{ backgroundColor: scene.sun }} />
      <svg viewBox="0 0 640 420" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M0 278c92-83 166-43 237-8 79 39 143 23 214-22 66-43 123-44 189-8v180H0Z" fill={scene.hillBack} />
        <path d="M0 322c92-43 165-30 250 6 89 39 176 28 250-6 61-28 100-27 140-15v113H0Z" fill={scene.hillFront} />
        <path d="M23 334c100-22 183-21 259-5m43 8c79 19 154 18 226-6" fill="none" stroke={scene.road} strokeDasharray="22 18" strokeLinecap="round" strokeWidth="5" />
      </svg>
      <div className="absolute inset-x-6 top-[38%] drop-shadow-[0_18px_18px_rgba(76,50,24,0.18)] sm:inset-x-10" aria-hidden="true">
        <svg viewBox="0 0 560 230" className="h-auto w-full">
          <defs><linearGradient id={`slideBusPaint${index}`} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#FB923C" /><stop offset="1" stopColor="#C2410C" /></linearGradient></defs>
          <path d="M25 55c0-27 20-48 48-48h360c39 0 66 23 81 56l29 67v66H25Z" fill={`url(#slideBusPaint${index})`} />
          <path d="M72 22h102v82H55l4-48c2-20 7-29 13-34Zm115 0h91v82h-91Zm104 0h88v82h-88Zm101 0h30c22 0 39 13 50 36l19 46h-99Z" fill="#B9D8DE" stroke="#FFF" strokeWidth="5" strokeLinejoin="round" />
          <path d="M29 126h505v34H29Z" fill="#FFF0D9" /><path d="M43 140h89m337 0h48" stroke="#EA580C" strokeWidth="5" strokeLinecap="round" />
          <text x="285" y="149" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="14" fontWeight="700" letterSpacing="2" fill="#A73A08">RAJVEER TRAVELS</text>
          <circle cx="112" cy="190" r="31" fill="#242321" /><circle cx="112" cy="190" r="14" fill="#D6D1C8" /><circle cx="430" cy="190" r="31" fill="#242321" /><circle cx="430" cy="190" r="14" fill="#D6D1C8" />
        </svg>
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 sm:bottom-5 sm:left-6 sm:right-6">
        <span className="rounded-full bg-white/95 px-3 py-2 text-[11px] font-semibold text-[#41574A] shadow-sm sm:px-4 sm:text-xs">{scene.title}</span>
        <span className="text-[10px] font-bold tracking-widest text-[#315943] sm:text-xs">{scene.place}</span>
      </div>
    </div>
  );
}

export default function TravelHeroCarousel() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setActive((current) => (current + 1) % scenes.length), 4000);
    return () => window.clearInterval(timer);
  }, []);

  const previous = () => setActive((current) => (current - 1 + scenes.length) % scenes.length);
  const next = () => setActive((current) => (current + 1) % scenes.length);

  return (
    <div className="relative min-h-[300px] min-w-0 overflow-hidden rounded-2xl sm:min-h-[380px] lg:min-h-[420px]">
      <div aria-hidden={active !== 0} className={`absolute inset-0 transition-opacity duration-700 ${active === 0 ? "opacity-100" : "pointer-events-none opacity-0"}`}><TravelHeroArtwork /></div>
      {scenes.slice(1).map((_, offset) => {
        const index = offset + 1;
        return <div key={index} aria-hidden={active !== index} className={`absolute inset-0 transition-opacity duration-700 ${active === index ? "opacity-100" : "pointer-events-none opacity-0"}`}><TravelScene index={index} /></div>;
      })}
      <div role="group" aria-label="Homepage travel pictures" className="absolute left-4 top-4 z-10 flex items-center gap-2 rounded-full border border-white/70 bg-white/95 p-1.5 shadow-md sm:left-5 sm:top-5">
        <button type="button" onClick={previous} aria-label="Previous picture" className="flex h-8 w-8 items-center justify-center rounded-full text-lg text-gray-700 transition hover:bg-orange-50 hover:text-brand-700">‹</button>
        {scenes.map((scene, index) => <button key={scene.place} type="button" onClick={() => setActive(index)} aria-label={`Show picture ${index + 1}: ${scene.title}`} aria-current={active === index ? "true" : undefined} className={`h-2.5 rounded-full transition-all ${active === index ? "w-6 bg-brand-600" : "w-2.5 bg-gray-300 hover:bg-gray-400"}`} />)}
        <button type="button" onClick={next} aria-label="Next picture" className="flex h-8 w-8 items-center justify-center rounded-full text-lg text-gray-700 transition hover:bg-orange-50 hover:text-brand-700">›</button>
      </div>
    </div>
  );
}
