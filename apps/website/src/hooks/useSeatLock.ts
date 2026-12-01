import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { SeatState } from "@/types/seat";

const LOCK_MINUTES = 2;

export function useSeatLock(
  tripId: string,
  options: { onExpired?: () => void; cleanupOnUnmount?: boolean } = {},
) {
  const [seats, setSeats] = useState<SeatState[]>([]);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const selectedRef = useRef<string[]>([]);

  const fetchSeatStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/seats/status?tripId=${tripId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch seat status");
      const data = await res.json();
      setSeats(data.seats ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch seat status");
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  const unlockSeats = useCallback(async (seatTemplateIds = selectedRef.current) => {
    if (!seatTemplateIds.length) return;
    const res = await fetch("/api/seats/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tripId, seatTemplateIds }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Failed to unlock seats");
    selectedRef.current = [];
    setExpiresAt(null);
    setSecondsRemaining(0);
    await fetchSeatStatus();
  }, [fetchSeatStatus, tripId]);

  const lockSeats = useCallback(async (seatTemplateIds: string[]) => {
    setError(null);
    const res = await fetch("/api/seats/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tripId, seatTemplateIds }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Failed to lock seats");
    selectedRef.current = seatTemplateIds;
    setExpiresAt(data.expiresAt);
    setSecondsRemaining(Math.max(0, Math.ceil((Date.parse(data.expiresAt) - Date.now()) / 1000)));
    await fetchSeatStatus();
    return { expiresAt: data.expiresAt as string };
  }, [fetchSeatStatus, tripId]);

  useEffect(() => {
    void fetchSeatStatus();
    const interval = window.setInterval(() => void fetchSeatStatus(), 5000);
    return () => window.clearInterval(interval);
  }, [fetchSeatStatus]);

  useEffect(() => {
    const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL;
    if (!realtimeUrl) return;
    const socket = io(realtimeUrl, { transports: ["websocket", "polling"], reconnection: true });
    const join = () => socket.emit("trip:join", tripId);
    const refresh = () => void fetchSeatStatus();
    const events = ["seat_held", "seat_released", "seat_booked", "payment_started", "payment_success", "payment_failed"];
    socket.on("connect", join);
    events.forEach((event) => socket.on(event, refresh));
    return () => {
      socket.emit("trip:leave", tripId);
      events.forEach((event) => socket.off(event, refresh));
      socket.off("connect", join);
      socket.disconnect();
    };
  }, [fetchSeatStatus, tripId]);

  useEffect(() => {
    if (!expiresAt) return;
    const interval = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0) {
        window.clearInterval(interval);
        const ids = selectedRef.current;
        selectedRef.current = [];
        void unlockSeats(ids).finally(() => options.onExpired?.());
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [expiresAt, options.onExpired, unlockSeats]);

  useEffect(() => () => {
    if (options.cleanupOnUnmount && selectedRef.current.length) {
      void unlockSeats(selectedRef.current);
    }
  }, [options.cleanupOnUnmount, unlockSeats]);

  return {
    seats,
    loading,
    error,
    expiresAt,
    secondsRemaining,
    lockSeats,
    unlockSeats,
    getAvailableSeats: () => seats.filter((seat) => seat.status === "AVAILABLE"),
    getLockedSeats: () => seats.filter((seat) => seat.status === "LOCKED"),
    refresh: fetchSeatStatus,
    formatCountdown: `${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, "0")}`,
    lockDurationMinutes: LOCK_MINUTES,
  };
}
