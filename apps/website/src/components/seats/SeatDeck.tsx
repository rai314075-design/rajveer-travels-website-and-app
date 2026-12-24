"use client";

import type { Deck, SeatState } from "@/types/seat";
import { Seat } from "./Seat";

type SeatVisualState = "available" | "locked" | "booked" | "partial" | "selected";

export function SeatDeck({
  deck,
  seats,
  columns,
  rows,
  getSeatState,
  onSeatClick,
}: {
  deck: Deck;
  seats: SeatState[];
  columns: number;
  rows: number;
  getSeatState: (seat: SeatState) => SeatVisualState;
  onSeatClick: (seat: SeatState) => void;
}) {
  const deckLabel = deck === "LOWER" ? "Lower deck" : "Upper deck";
  const deckSeats = seats.filter((seat) => seat.deck === deck);

  return (
    <section aria-label={`${deckLabel} seat layout`}>
      <h3 className="mb-3 text-center text-sm font-bold text-gray-800">{deckLabel}</h3>
      <div className="mb-2 flex h-8 items-center justify-center gap-1 text-xs font-medium text-gray-500" aria-label="Front of bus">
        {deck === "LOWER" && <span aria-hidden="true" className="text-base">◉</span>}
        <span>Front / driver</span>
      </div>
      <div
        className="mx-auto grid w-fit max-w-full rounded-2xl border-4 border-gray-300 bg-white p-2 shadow-inner sm:p-3 [--seat-cell:clamp(1.875rem,9vw,2.25rem)] [--seat-aisle:clamp(1rem,6vw,1.5rem)] [--seat-gap:clamp(0.25rem,1.5vw,0.5rem)]"
        style={{
          gridTemplateColumns: `repeat(${columns}, var(--seat-cell))`,
          gridTemplateRows: `repeat(${rows}, calc(var(--seat-cell) * 2))`,
          columnGap: "var(--seat-gap)",
          rowGap: "var(--seat-gap)",
          // The center track is a plain aisle with extra breathing room.
          ...(columns >= 3 ? { gridTemplateColumns: Array.from({ length: columns }, (_, index) => index === 2 ? "var(--seat-aisle)" : "var(--seat-cell)").join(" ") } : {}),
        }}
      >
        {deckSeats.map((seat) => (
          <Seat
            key={seat.seatTemplateId}
            seat={seat}
            state={getSeatState(seat)}
            onClick={() => onSeatClick(seat)}
          />
        ))}
      </div>
    </section>
  );
}
