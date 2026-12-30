/** Compact key for the seat shapes and availability states. */
export function SeatLegend() {
  return (
    <div className="mb-4 grid grid-cols-2 gap-x-2 gap-y-2 text-[11px] min-[380px]:grid-cols-3 sm:flex sm:flex-wrap sm:gap-x-4 sm:text-sm">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-[#EADFD1] bg-[#FBF8F3] text-[8px] text-[#514A43] sm:h-9 sm:w-9 sm:text-[9px]"><i className="absolute top-1 h-1 w-4 rounded-full bg-current opacity-50" />SEAT</span><span>Available Seat</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="relative flex h-16 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-[#EADFD1] bg-[#FBF8F3] text-[8px] text-[#514A43] sm:h-[4.5rem] sm:w-9 sm:text-[9px]"><i className="absolute left-1 right-1 top-1 h-0.5 bg-current opacity-50" />BED</span><span>Available Sleeper</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-brand-600 bg-brand-600 text-[8px] font-bold text-white sm:h-9 sm:w-9 sm:text-[9px]">A1</span><span>Selected</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="h-8 w-8 shrink-0 rounded-md border-2 border-amber-400 bg-amber-50 sm:h-9 sm:w-9" /><span>Locked (10 min)</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-[#D7D1C8] bg-[#F6F2EC] text-lg text-[#77716A] sm:h-9 sm:w-9">×</span><span>Booked</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-amber-500 bg-amber-50 text-[#515A3D] sm:h-9 sm:w-9">◷</span><span>Partially available</span></div>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2"><span className="h-8 w-8 shrink-0 rounded-md border-2 border-pink-400 bg-pink-50 text-[#515A3D] sm:h-9 sm:w-9" /><span>Ladies only</span></div>
    </div>
  );
}
