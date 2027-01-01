"use client";

import TravelHeroArtwork from "@/components/TravelHeroArtwork";

export default function TravelHeroCarousel() {
  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-8">
      <div className="min-w-0 px-1 py-3 sm:px-3 lg:py-8">
        <h1 className="max-w-xl font-serif text-4xl font-bold leading-[1.04] tracking-tight text-[#242321] sm:text-5xl lg:text-6xl">Find your next bus journey</h1>
        <p className="mt-3 max-w-lg text-base leading-7 text-[#68645E] sm:text-lg">Compare upcoming trips and choose a route that works for you.</p>
      </div>
      <div className="relative hidden min-h-[240px] min-w-0 overflow-hidden rounded-2xl md:block sm:min-h-[320px] lg:min-h-[360px]">
        <TravelHeroArtwork />
      </div>
    </div>
  );
}
