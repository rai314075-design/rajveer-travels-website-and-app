"use client";

import { useEffect, useState } from "react";
import { SeatDeck } from "./SeatDeck";

type Deck = "LOWER" | "UPPER";
type Seat = { _id?: string; seatNo: string; row: number; col: number; deck: Deck; type: "SEATER" | "SLEEPER"; orientation: "VERTICAL" | "HORIZONTAL"; genderRestriction: "ANY" | "FEMALE" | "MALE"; status: "AVAILABLE" | "LOCKED" | "BOOKED" };
type LayoutResponse = { bus: { id: string; busNumber: string; operator: string; description: string }; layout: { rows: number; cols: number; decks: Deck[]; seats: Seat[] } };

export default function SelectBusSeatsPage({ params }: { params: { slug: string } }) {
  const [data, setData] = useState<LayoutResponse | null>(null);
  const [activeDeck, setActiveDeck] = useState<Deck>("LOWER");
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch(`/api/bus/${params.slug}/layout`).then((response) => response.json()).then((result) => {
      if (result.layout) {
        setData(result);
        setActiveDeck(result.layout.decks[0] || "LOWER");
      } else setMessage(result.error || "Layout not available");
      setLoading(false);
    }).catch(() => { setMessage("Could not load this bus layout"); setLoading(false); });
  }, [params.slug]);

  const selectedSeats = data?.layout.seats.filter((seat) => selected.includes(`${seat.deck}-${seat.seatNo}`)) || [];

  function toggleSeat(seat: Seat) {
    if (seat.status !== "AVAILABLE") return;
    const id = `${seat.deck}-${seat.seatNo}`;
    if (selected.includes(id)) {
      setSelected((current) => current.filter((item) => item !== id));
    } else if (selected.length < 6) {
      setSelected((current) => [...current, id]);
      setMessage("");
    } else {
      setMessage("You can select a maximum of 6 seats.");
    }
  }

  if (loading) return <main className="mx-auto max-w-5xl px-6 py-12 text-gray-500">Loading seat layout...</main>;
  if (!data) return <main className="mx-auto max-w-5xl px-6 py-12"><div className="rounded-xl bg-red-50 p-6 text-red-700">{message || "Bus layout not found"}</div></main>;

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <a href="/search" className="text-sm font-semibold text-brand-700">← Back to buses</a>
        <div className="mt-4 rounded-2xl bg-gray-950 p-6 text-white shadow-lg">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">Select seats</p>
          <h1 className="mt-2 text-3xl font-bold">{data.bus.operator} · {data.bus.busNumber}</h1>
          {data.bus.description && <p className="mt-3 max-w-2xl text-sm text-gray-300">{data.bus.description}</p>}
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-400">Bus layout</p><h2 className="mt-1 text-xl font-bold">Choose your seat</h2></div>
              <div className="flex gap-2">{data.layout.decks.map((deck) => <button key={deck} type="button" onClick={() => setActiveDeck(deck)} className={`min-h-11 rounded-lg px-4 py-2 text-sm font-semibold ${activeDeck === deck ? "bg-brand-600 text-white" : "border text-gray-600"}`}>{deck === "LOWER" ? "Lower deck" : "Upper deck"}</button>)}</div>
            </div>
            <div className="mt-5">
              <SeatDeck deck={activeDeck} rows={data.layout.rows} cols={data.layout.cols} seats={data.layout.seats} selected={selected} onToggle={toggleSeat} />
            </div>
            <div className="mt-4 flex flex-wrap gap-4 text-xs text-gray-600"><span><i className="mr-1 inline-block h-3 w-3 rounded bg-blue-100" />Available seater</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-amber-100" />Available sleeper</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-blue-600" />Selected</span><span><i className="mr-1 inline-block h-3 w-3 rounded bg-red-600" />Booked</span></div>
          </section>

          <aside className="sticky top-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Seat preview</p>
            <h2 className="mt-2 text-xl font-bold">{selected.length} / 6 seats</h2>
            <div className="mt-4 space-y-2">{selectedSeats.length ? selectedSeats.map((seat) => <div key={`${seat.deck}-${seat.seatNo}`} className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900">{seat.seatNo} · {seat.type.toLowerCase()}</div>) : <p className="text-sm text-gray-500">Select an available seat to add it here.</p>}</div>
            <div className="mt-5 border-t pt-4"><button type="button" disabled={!selected.length} onClick={() => setMessage("Select pickup and drop points on the trip page to calculate your fare.")} className="mt-2 w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-gray-300">Continue</button></div>
            {message && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{message}</p>}
          </aside>
        </div>
      </div>
    </main>
  );
}
