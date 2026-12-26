"use client";

import { useEffect, useState } from "react";
import TravelHeroArtwork from "@/components/TravelHeroArtwork";

const scenes = [
  { title: "A new road awaits", sky: "#DCEAE7", sun: "#F2C77E", hillBack: "#A6C3A0", hillFront: "#698D72", road: "#F7EBD7", place: "HILLSIDE ROUTES" },
  { title: "Take the scenic way", sky: "#DCE9F3", sun: "#F1C87B", hillBack: "#95B8B8", hillFront: "#557E7B", road: "#F8E9D5", place: "MOUNTAIN JOURNEYS" },
  { title: "Make room for a getaway", sky: "#F4E4D6", sun: "#EBAF74", hillBack: "#D3A17D", hillFront: "#8A7469", road: "#FAF0E2", place: "COASTAL ROUTES" },
  { title: "Your next stop is closer", sky: "#E6E2EF", sun: "#F3C889", hillBack: "#A9A6B9", hillFront: "#71798A", road: "#F7EBD7", place: "CITY TO CITY" },
];

const slogans = [
  { en: "Good journeys start right here.", hi: "हर सफ़र की शुरुआत यहीं से।", subEn: "Comfortable rides, trusted operators, and a smoother way to get where you’re going.", subHi: "आरामदायक बसें खोजें और भरोसे के साथ अपनी मंज़िल तक पहुँचें।" },
  { en: "The road ahead looks brighter.", hi: "आगे का रास्ता और भी ख़ास है।", subEn: "Settle in, relax, and enjoy a more comfortable way to travel.", subHi: "आराम से बैठें और अपने सफ़र का आनंद लें।" },
  { en: "Make the journey part of the getaway.", hi: "सफ़र को भी छुट्टी का हिस्सा बनाएँ।", subEn: "Find a comfortable ride and enjoy the sights along the way.", subHi: "आरामदायक सफ़र चुनें और रास्ते के नज़ारों का आनंद लें।" },
  { en: "Your next stop is within reach.", hi: "आपकी अगली मंज़िल अब पास है।", subEn: "Find a bus, choose your seat, and get moving with confidence.", subHi: "बस खोजें, अपनी सीट चुनें और भरोसे के साथ निकलें।" },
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

export default function TravelHeroCarousel({ hindi }: { hindi: boolean }) {
  const [active, setActive] = useState(0);
  const slogan = slogans[active];

  useEffect(() => {
    const timer = window.setInterval(() => setActive((current) => (current + 1) % scenes.length), 4000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="grid min-w-0 gap-7 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-8">
      <div className="min-w-0 px-1 py-3 sm:px-3 lg:py-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Rajveer Travels · Your journey, made easier</p>
        <h1 className="mt-5 max-w-xl font-serif text-4xl font-bold leading-[1.04] tracking-tight text-[#242321] sm:text-5xl lg:text-6xl">{hindi ? slogan.hi : slogan.en}</h1>
        <p className="mt-5 max-w-lg text-base leading-7 text-[#68645E] sm:text-lg">{hindi ? slogan.subHi : slogan.subEn}</p>
        <div className="mt-6 flex flex-wrap gap-2.5 text-xs font-semibold text-[#514C46] sm:mt-8 sm:gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#EADFD1] bg-white px-3.5 py-2.5"><span className="h-2 w-2 rounded-full bg-orange-500" />Trusted operators</span>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#EADFD1] bg-white px-3.5 py-2.5"><span className="font-bold text-brand-700">↔</span>Easy booking</span>
        </div>
      </div>
      <div className="relative min-h-[300px] min-w-0 overflow-hidden rounded-2xl sm:min-h-[380px] lg:min-h-[420px]">
        <div aria-hidden={active !== 0} className={`absolute inset-0 transition-opacity duration-700 ${active === 0 ? "opacity-100" : "pointer-events-none opacity-0"}`}><TravelHeroArtwork /></div>
        {scenes.slice(1).map((_, offset) => {
          const index = offset + 1;
          return <div key={index} aria-hidden={active !== index} className={`absolute inset-0 transition-opacity duration-700 ${active === index ? "opacity-100" : "pointer-events-none opacity-0"}`}><TravelScene index={index} /></div>;
        })}
        <div aria-hidden="true" className="absolute left-4 top-4 z-10 flex items-center gap-2 rounded-full border border-white/70 bg-white/95 p-2 shadow-md sm:left-5 sm:top-5">
          {scenes.map((scene, index) => <span key={scene.place} className={`h-2.5 rounded-full transition-all ${active === index ? "w-6 bg-brand-600" : "w-2.5 bg-gray-300"}`} />)}
        </div>
      </div>
    </div>
  );
}
