"use client";

type Deck = "LOWER" | "UPPER";
type Seat = {
  _id?: string;
  seatNo: string;
  row: number;
  col: number;
  deck: Deck;
  type: "SEATER" | "SLEEPER";
  orientation: "VERTICAL" | "HORIZONTAL";
  genderRestriction: "ANY" | "FEMALE" | "MALE";
  status: "AVAILABLE" | "LOCKED" | "BOOKED";
};

export function SeatDeck({ deck, rows, cols, seats, selected, onToggle }: {
  deck: Deck;
  rows: number;
  cols: number;
  seats: Seat[];
  selected: string[];
  onToggle: (seat: Seat) => void;
}) {
  const deckSeats = seats.filter((seat) => seat.deck === deck);
  const seatAt = (row: number, col: number) => deckSeats.find((seat) => seat.row === row && seat.col === col);
  const aisleCol = Math.floor(cols / 2);

  return (
    <section aria-label={`${deck === "LOWER" ? "Lower" : "Upper"} deck seat layout`}>
      <h3 className="mb-3 text-lg font-bold text-gray-900">{deck === "LOWER" ? "Lower deck" : "Upper deck"}</h3>
      <div className="mb-2 flex items-center justify-center gap-2 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        <span aria-hidden="true">🚌</span> Front / driver
      </div>
      <div
        className="mx-auto grid w-full max-w-2xl gap-1.5 rounded-2xl border-4 border-gray-300 bg-white p-2 shadow-inner sm:gap-2 sm:p-4"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(48px, auto))` }}
      >
        {Array.from({ length: rows * cols }, (_, index) => {
          const row = Math.floor(index / cols);
          const col = index % cols;
          const seat = seatAt(row, col);
          if (!seat) return <div key={`${row}-${col}`} aria-hidden="true" className={col === aisleCol ? "min-h-12 rounded bg-gray-100" : "min-h-12 rounded border border-dashed border-gray-200 bg-gray-50"} />;

          const id = `${seat.deck}-${seat.seatNo}`;
          const isSelected = selected.includes(id);
          const isAvailable = seat.status === "AVAILABLE";
          const stateStyle = isSelected
            ? "border-blue-600 bg-blue-100 text-blue-900 shadow-[0_0_0_3px_rgba(37,99,235,0.25)]"
            : seat.status === "BOOKED"
              ? "border-red-700 bg-red-600 text-white"
              : seat.status === "LOCKED"
                ? "border-yellow-400 bg-yellow-100 text-yellow-900"
                : seat.genderRestriction === "FEMALE"
                  ? "border-pink-300 bg-pink-50 text-pink-900"
                  : seat.type === "SLEEPER"
                    ? "border-amber-400 bg-amber-100 text-amber-950"
                    : "border-blue-300 bg-blue-50 text-blue-900";

          return (
            <button
              key={id}
              type="button"
              disabled={!isAvailable}
              onClick={() => onToggle(seat)}
              title={`${seat.seatNo} · ${seat.status === "AVAILABLE" ? (seat.genderRestriction === "FEMALE" ? "Ladies only" : "Available") : seat.status.toLowerCase()}`}
              className={`relative flex min-h-12 min-w-0 flex-col items-center justify-center border-2 p-1 text-center transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-70 ${seat.type === "SLEEPER" ? "rounded-xl" : "rounded-lg"} ${stateStyle}`}
              style={{ gridRow: row + 1, gridColumn: col + 1 }}
            >
              <span className="text-xs font-bold leading-tight">{seat.seatNo}</span>
              <span className="mt-0.5 text-[9px] uppercase leading-tight sm:text-[10px]">
                {isSelected ? "Selected" : seat.status === "BOOKED" ? "Booked" : seat.status === "LOCKED" ? "Held" : seat.genderRestriction === "FEMALE" ? "Ladies only" : seat.type === "SLEEPER" ? "Sleeper" : "Seater"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
