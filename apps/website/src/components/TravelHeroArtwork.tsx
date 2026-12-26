export default function TravelHeroArtwork() {
  return (
    <div className="relative isolate min-h-[300px] overflow-hidden rounded-2xl bg-[#DFEBE7] sm:min-h-[380px] lg:min-h-[420px]" aria-hidden="true">
      <div className="absolute right-10 top-6 h-24 w-24 rounded-full bg-[#F3C889] sm:right-16 sm:top-8 sm:h-32 sm:w-32" />
      <svg viewBox="0 0 640 420" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <path d="M0 278c92-83 166-43 237-8 79 39 143 23 214-22 66-43 123-44 189-8v180H0Z" fill="#9FBD9C" />
        <path d="M0 322c92-43 165-30 250 6 89 39 176 28 250-6 61-28 100-27 140-15v113H0Z" fill="#688C71" />
        <path d="M23 334c100-22 183-21 259-5m43 8c79 19 154 18 226-6" fill="none" stroke="#F7EBD7" strokeDasharray="22 18" strokeLinecap="round" strokeWidth="5" />
      </svg>
      <div className="absolute inset-x-6 top-[38%] drop-shadow-[0_18px_18px_rgba(76,50,24,0.18)] sm:inset-x-10">
        <svg viewBox="0 0 560 230" className="h-auto w-full" role="img" aria-label="Illustration of an orange Rajveer Travels bus on a road">
          <defs><linearGradient id="rtBusPaint" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#FB923C" /><stop offset="1" stopColor="#C2410C" /></linearGradient></defs>
          <path d="M25 55c0-27 20-48 48-48h360c39 0 66 23 81 56l29 67v66H25Z" fill="url(#rtBusPaint)" />
          <path d="M72 22h102v82H55l4-48c2-20 7-29 13-34Zm115 0h91v82h-91Zm104 0h88v82h-88Zm101 0h30c22 0 39 13 50 36l19 46h-99Z" fill="#B9D8DE" stroke="#FFF" strokeWidth="5" strokeLinejoin="round" />
          <path d="M29 126h505v34H29Z" fill="#FFF0D9" /><path d="M43 140h89m337 0h48" stroke="#EA580C" strokeWidth="5" strokeLinecap="round" />
          <text x="285" y="149" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="14" fontWeight="700" letterSpacing="2" fill="#A73A08">RAJVEER TRAVELS</text>
          <rect x="524" y="116" width="19" height="17" rx="4" fill="#FFF0C2" />
          <circle cx="112" cy="190" r="31" fill="#242321" /><circle cx="112" cy="190" r="14" fill="#D6D1C8" /><circle cx="430" cy="190" r="31" fill="#242321" /><circle cx="430" cy="190" r="14" fill="#D6D1C8" />
        </svg>
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 sm:bottom-5 sm:left-6 sm:right-6">
        <span className="rounded-full bg-white/95 px-3 py-2 text-[11px] font-semibold text-[#41574A] shadow-sm sm:px-4 sm:text-xs">Comfortable buses · Helpful support</span>
        <span className="text-[10px] font-bold tracking-widest text-[#315943] sm:text-xs">INDIA, YOUR WAY</span>
      </div>
    </div>
  );
}
