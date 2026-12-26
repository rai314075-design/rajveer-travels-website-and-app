"use client";

import { memo } from "react";
import type { SeatState } from "@/types/seat";

interface SeatProps {
  seat: SeatState;
  state: "available" | "locked" | "booked" | "partial" | "selected";
  onClick: (seatId: string) => void;
}

export const Seat = memo(function Seat({ seat, state, onClick }: SeatProps) {
  const horizontalSleeper = seat.type === "SLEEPER" && seat.colSpan > seat.rowSpan;
  const stateStyles = {
    selected: "border-brand-600 bg-brand-600 text-white shadow-sm",
    available: `${seat.genderRestriction === "FEMALE" ? "border-pink-500" : "border-gray-400"} bg-white text-gray-800`,
    locked: "border-amber-400 bg-amber-100 text-amber-950",
    booked: "border-gray-400 bg-gray-300 text-gray-600 opacity-75",
    partial: "border-amber-500 bg-amber-100 text-amber-950",
  }[state];

  return (
    <button
      type="button"
      onClick={() => onClick(seat.seatTemplateId)}
      aria-label={`Seat ${seat.seatNumber}, ${state}${seat.genderRestriction === "FEMALE" ? ", ladies only" : ""}`}
      className={`relative flex shrink-0 flex-col items-center justify-center rounded-md border-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${stateStyles} ${seat.type === "SLEEPER" ? "rounded-lg" : ""} ${state === "booked" || state === "locked" || state === "partial" ? "cursor-not-allowed" : "cursor-pointer hover:brightness-95"}`}
      style={{
        gridColumn: `${seat.xPosition + 1} / span ${seat.colSpan}`,
        gridRow: `${seat.yPosition + 1} / span ${seat.rowSpan}`,
        width: horizontalSleeper ? "calc(var(--seat-cell) * 2)" : "var(--seat-cell)",
        height: seat.type === "SLEEPER" && !horizontalSleeper ? "calc(var(--seat-cell) * 2)" : "var(--seat-cell)",
        minWidth: horizontalSleeper ? "calc(var(--seat-cell) * 2)" : "var(--seat-cell)",
      }}
      title={`${seat.seatNumber} - ${state === "partial" ? "partially available" : state}${seat.genderRestriction === "FEMALE" ? " - ladies only" : ""}`}
    >
      {seat.type === "SLEEPER" ? (
        <span aria-hidden="true" className={`absolute bg-current opacity-40 ${horizontalSleeper ? "left-1 top-1 bottom-1 w-0.5" : "left-1 right-1 top-1 h-0.5"}`} />
      ) : (
        <span aria-hidden="true" className="absolute left-1/2 top-1 h-1 w-4 -translate-x-1/2 rounded-full bg-current opacity-50" />
      )}
      <span className="z-10 text-[10px] font-semibold leading-none">{seat.seatNumber}</span>
      {state === "booked" && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-2xl font-bold opacity-70">×</span>}
      {state === "locked" && <span aria-hidden="true" className="absolute bottom-0 right-0 text-[9px]">•</span>}
      {state === "partial" && <span className="absolute bottom-0 right-0 text-[9px]" aria-label="Partially available">◷</span>}
    </button>
  );
});
