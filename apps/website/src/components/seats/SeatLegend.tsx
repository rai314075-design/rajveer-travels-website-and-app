/** Compact key for the seat shapes and availability states. */
export function SeatLegend() {
  return (
    <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-xs sm:text-sm">
      <div className="flex items-center gap-2"><span className="relative flex h-9 w-9 items-center justify-center rounded-md border-2 border-gray-400 bg-white text-[9px] text-gray-700"><i className="absolute top-1 h-1 w-4 rounded-full bg-current opacity-50" />SEAT</span><span>Available Seat</span></div>
      <div className="flex items-center gap-2"><span className="relative flex h-[4.5rem] w-9 items-center justify-center rounded-lg border-2 border-gray-400 bg-white text-[9px] text-gray-700"><i className="absolute left-1 right-1 top-1 h-0.5 bg-current opacity-50" />BED</span><span>Available Sleeper</span></div>
      <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-md border-2 border-brand-600 bg-brand-600 text-[9px] font-bold text-white">A1</span><span>Selected</span></div>
      <div className="flex items-center gap-2"><span className="h-9 w-9 rounded-md border-2 border-amber-400 bg-amber-100" /><span>Locked (10 min)</span></div>
      <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-md border-2 border-gray-400 bg-gray-300 text-lg text-gray-600">×</span><span>Booked</span></div>
      <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-md border-2 border-amber-500 bg-amber-100 text-gray-800">◷</span><span>Partially available</span></div>
      <div className="flex items-center gap-2"><span className="h-9 w-9 rounded-md border-2 border-pink-500 bg-white" /><span>Ladies only</span></div>
    </div>
  );
}
