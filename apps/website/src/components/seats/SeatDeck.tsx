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
        className="mx-auto grid w-fit max-w-full rounded-2xl border-4 border-gray-300 bg-white p-3 shadow-inner"
        style={{
          gridTemplateColumns: `repeat(${columns}, 36px)`,
          gridTemplateRows: `repeat(${rows}, 72px)`,
          columnGap: "8px",
          rowGap: "8px",
          // The center track is a plain aisle with extra breathing room.
          ...(columns >= 3 ? { gridTemplateColumns: Array.from({ length: columns }, (_, index) => `${index === 2 ? 24 : 36}px`).join(" ") } : {}),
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
