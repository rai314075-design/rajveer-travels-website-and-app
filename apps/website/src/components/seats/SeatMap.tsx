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
  const [loadError, setLoadError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [selectedSeats, setSelectedSeats] = useState<string[]>(initialSelection);
  const selectedSeatsRef = useRef(selectedSeats);
  selectedSeatsRef.current = selectedSeats;
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [activeDeck, setActiveDeck] = useState<Deck>("LOWER");

  useEffect(() => setSelectedSeats(initialSelection), [initialSelection.join("|")]);

  // Fetch seat status
  useEffect(() => {
    const controller = new AbortController();
    async function loadSeats() {
      setLoading(true);
      setLoadError("");
      try {
        const res = await fetch(`/api/seats/status?tripId=${encodeURIComponent(tripId)}&fromKm=${fromKm}&toKm=${toKm}`, { cache: "no-store", signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load the seat map.");
        setSeats(data.seats);
        setRemainingSeats(data.remainingSeats);
      } catch (error) {
        if (error instanceof Error && error.name !== "AbortError") setLoadError(error.message || "Could not load the seat map.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadSeats();
    return () => controller.abort();
  }, [tripId, fromKm, toKm, retryKey]);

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
    return <div className="p-4 text-gray-500">Loading seat map...</div>;
  }
  if (loadError) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p>{loadError}</p><button type="button" onClick={() => setRetryKey((key) => key + 1)} className="mt-3 min-h-11 rounded-lg bg-brand-600 px-4 font-semibold text-white">Try loading again</button></div>;

  // Group seats by deck
  const lowerDeck = seats.filter((s) => s.deck === "LOWER");
  const upperDeck = seats.filter((s) => s.deck === "UPPER");

  const maxX = Math.max(...seats.map((s) => s.xPosition + s.colSpan), 5);
  const maxY = Math.max(...seats.map((s) => s.yPosition + s.rowSpan), 1);

  return (
    <div className="min-w-0 space-y-4 rounded-xl bg-white p-3 shadow sm:p-6">
      <div className="mb-4 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <h2 className="text-lg font-bold sm:text-xl">Select Your Seats</h2>
        <span className="text-xs text-gray-500 sm:text-sm">{remainingSeats === null ? "Loading availability..." : `${remainingSeats} remaining · ${selectedSeats.length} selected`}</span>
      </div>
      <SeatLegend />

      {/* Deck Tabs */}
      <div className="flex gap-2 border-b mb-4">
        <button
          onClick={() => setActiveDeck("LOWER")}
          className={`min-h-11 px-4 py-2 text-sm font-medium border-b-2 ${
            activeDeck === "LOWER"
              ? "border-brand-600 text-brand-600"
              : "border-transparent text-gray-400 hover:text-gray-600"
          }`}
        >
          Lower Deck
        </button>
        {upperDeck.length > 0 && (
          <button
            onClick={() => setActiveDeck("UPPER")}
            className={`min-h-11 px-4 py-2 text-sm font-medium border-b-2 ${
              activeDeck === "UPPER"
                ? "border-brand-600 text-brand-600"
                : "border-transparent text-gray-400 hover:text-gray-600"
            }`}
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
