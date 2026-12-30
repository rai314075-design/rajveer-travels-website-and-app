"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SeatState,
  Deck,
} from "@/types/seat";
import { SeatDeck } from "./SeatDeck";
import { SeatLegend } from "./SeatLegend";

interface SeatMapProps {
  tripId: string;
  fromKm: number;
  toKm: number;
  onSeatSelect: (seatIds: string[]) => void;
  onSeatDeselect: (seatIds: string[]) => void;
  initialSelection?: string[];
  onInspectSeat?: (seat: SeatState) => void;
}

export function SeatMap({
  tripId,
  fromKm,
  toKm,
  onSeatSelect,
  onSeatDeselect,
  initialSelection = [],
  onInspectSeat,
}: SeatMapProps) {
  const [seats, setSeats] = useState<SeatState[]>([]);
  const [remainingSeats, setRemainingSeats] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSeats, setSelectedSeats] = useState<string[]>(initialSelection);
  const selectedSeatsRef = useRef(selectedSeats);
  selectedSeatsRef.current = selectedSeats;
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [activeDeck, setActiveDeck] = useState<Deck>("LOWER");

  useEffect(() => setSelectedSeats(initialSelection), [initialSelection.join("|")]);

  // Fetch seat status
  useEffect(() => {
    async function loadSeats() {
      const res = await fetch(`/api/seats/status?tripId=${tripId}&fromKm=${fromKm}&toKm=${toKm}`);
      if (res.ok) {
        const data = await res.json();
        setSeats(data.seats);
        setRemainingSeats(data.remainingSeats);
      }
      setLoading(false);
    }
    loadSeats();
  }, [tripId, fromKm, toKm]);

  useEffect(() => {
    const unavailable = selectedSeats.filter((seatId) => seats.some((seat) => seat.seatTemplateId === seatId && seat.status !== "AVAILABLE"));
    if (!unavailable.length) return;
    setSelectedSeats((current) => current.filter((id) => !unavailable.includes(id)));
    onSeatDeselect(unavailable);
    const labels = unavailable.map((id) => seats.find((seat) => seat.seatTemplateId === id)?.seatNumber).filter(Boolean);
    showMessage("error", `Seat ${labels.join(", ")} was just booked for this stretch. Please choose another seat.`);
  }, [seats]);

  // Poll for lock expiration / seat status updates
  useEffect(() => {
    const interval = setInterval(() => {
      fetch(`/api/seats/status?tripId=${tripId}&fromKm=${fromKm}&toKm=${toKm}`)
        .then((res) => res.json())
        .then((data) => {
          setSeats(data.seats);
          setRemainingSeats(data.remainingSeats);
        })
        .catch(console.error);
    }, 20_000);

    const refreshOnFocus = () => { if (document.visibilityState === "visible") void fetch(`/api/seats/status?tripId=${tripId}&fromKm=${fromKm}&toKm=${toKm}`).then((res) => res.json()).then((data) => { setSeats(data.seats); setRemainingSeats(data.remainingSeats); }).catch(console.error); };
    document.addEventListener("visibilitychange", refreshOnFocus);

    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", refreshOnFocus); };
  }, [tripId, fromKm, toKm]);

  // --- Seat selection actions ------------------------------------------

  const toggleSeat = useCallback((seatId: string) => {
    const current = selectedSeatsRef.current;
    if (current.includes(seatId)) {
      const newSelection = current.filter((id) => id !== seatId);
      selectedSeatsRef.current = newSelection;
      setSelectedSeats(newSelection);
      onSeatDeselect([seatId]);
    } else {
      const newSelection = [...current, seatId];
      selectedSeatsRef.current = newSelection;
      setSelectedSeats(newSelection);
      onSeatSelect([seatId]);
    }
  }, [onSeatDeselect, onSeatSelect]);

  const lockSelectedSeats = async () => {
    if (selectedSeats.length === 0) {
      showMessage("error", "Please select at least one seat");
      return;
    }

    try {
      const res = await fetch("/api/seats/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId,
          seatTemplateIds: selectedSeats,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Failed to lock seats");
      }

      const data = await res.json();
      showMessage("success", `Seats locked for 5 minutes`);
      // Clear selection after successful lock
      const prev = [...selectedSeats];
      setSelectedSeats([]);
      onSeatDeselect(prev);
    } catch (err: any) {
      showMessage("error", err.message || "Failed to lock seats");
    }
  };

  const showMessage = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  // --- Helper functions ------------------------------------------------

  const getSeatState = (seat: SeatState): "available" | "locked" | "booked" | "partial" | "selected" => {
    if (selectedSeats.includes(seat.seatTemplateId)) return "selected";
    if (seat.availabilityState === "HELD") return "locked";
    if (seat.availabilityState === "PARTIAL") return "partial";
    switch (seat.status) {
      case "AVAILABLE": return "available";
      case "LOCKED": return "locked";
      case "PAYMENT_PENDING": return "locked";
      case "BOOKED": return "booked";
      default: return "available";
    }
  };

  const handleSeatClick = useCallback((seatId: string) => {
    const seat = seats.find((item) => item.seatTemplateId === seatId);
    if (!seat) return;
    const unavailable = !selectedSeatsRef.current.includes(seatId) && (
      seat.availabilityState === "HELD"
      || seat.availabilityState === "PARTIAL"
      || seat.status === "LOCKED"
      || seat.status === "PAYMENT_PENDING"
      || seat.status === "BOOKED"
    );
    if (unavailable) onInspectSeat?.(seat);
    else toggleSeat(seatId);
  }, [onInspectSeat, seats, toggleSeat]);

  // --- Render ----------------------------------------------------------

  if (loading) {
    return <div aria-label="Loading seat map" className="min-h-64 animate-pulse rounded-2xl border border-[#EAE5DD] bg-white p-4 text-sm text-[#77716A]">Loading seat map…</div>;
  }

  // Group seats by deck
  const lowerDeck = seats.filter((s) => s.deck === "LOWER");
  const upperDeck = seats.filter((s) => s.deck === "UPPER");

  const maxX = Math.max(...seats.map((s) => s.xPosition + s.colSpan), 5);
  const maxY = Math.max(...seats.map((s) => s.yPosition + s.rowSpan), 1);

  return (
    <div className="min-w-0 space-y-4 rounded-2xl border border-[#EAE5DD] bg-white p-3 shadow-[0_8px_24px_rgba(80,55,30,0.06)] sm:p-6">
      <div className="mb-4 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <h2 className="font-serif text-xl font-bold text-[#242321]">Select Your Seats</h2>
        <span className="text-xs text-[#77716A] sm:text-sm">{remainingSeats === null ? "Loading availability…" : `${remainingSeats} remaining · ${selectedSeats.length} selected`}</span>
      </div>
      <SeatLegend />

      {/* Deck Tabs */}
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setActiveDeck("LOWER")}
          className={`min-h-11 rounded-full border px-4 py-2 text-sm font-semibold ${activeDeck === "LOWER" ? "border-brand-600 bg-brand-600 text-white" : "border-[#D7D1C8] bg-white text-[#77716A]"}`}
        >
          Lower Deck
        </button>
        {upperDeck.length > 0 && (
          <button
            onClick={() => setActiveDeck("UPPER")}
            className={`min-h-11 rounded-full border px-4 py-2 text-sm font-semibold ${activeDeck === "UPPER" ? "border-brand-600 bg-brand-600 text-white" : "border-[#D7D1C8] bg-white text-[#77716A]"}`}
          >
            Upper Deck
          </button>
        )}
      </div>

      <div className="max-w-full overflow-x-auto overscroll-x-contain pb-2">
        <SeatDeck
          deck={activeDeck}
          seats={seats}
          columns={maxX}
          rows={maxY}
          getSeatState={getSeatState}
          onSeatClick={handleSeatClick}
        />
      </div>

      {/* Message toast */}
      {message && (
        <div
          className={`fixed inset-x-4 bottom-32 z-50 mx-auto max-w-md rounded-lg px-4 py-2 text-sm shadow-lg text-white sm:bottom-4 ${
            message.type === "success" ? "bg-green-600" : "bg-red-600"
          }`}
        >
          {message.text}
        </div>
      )}
    </div>
  );
}
