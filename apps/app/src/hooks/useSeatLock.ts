import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { formatSeatLockCountdown, SEAT_LOCK_MINUTES } from "@rajveer/shared";

export function useSeatLock(
  tripId: string,
  options: { onExpired?: () => void; cleanupOnUnmount?: boolean } = {},
) {
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const seatIds = useRef<string[]>([]);
  const points = useRef<{ pickupId?: string; dropId?: string }>({});
  const onExpiredRef = useRef(options.onExpired);
  const cleanupOnUnmountRef = useRef(options.cleanupOnUnmount);
  useEffect(() => { onExpiredRef.current = options.onExpired; }, [options.onExpired]);
  useEffect(() => { cleanupOnUnmountRef.current = options.cleanupOnUnmount; }, [options.cleanupOnUnmount]);

  const unlockSeats = useCallback(async (ids = seatIds.current) => {
    if (!ids.length) return;
    await api("/api/seats/unlock", { method: "POST", body: { tripId, seatTemplateIds: ids, ...points.current } });
    seatIds.current = [];
    setExpiresAt(null);
    setSecondsRemaining(0);
  }, [tripId]);

  const lockSeats = useCallback(async (ids: string[], pickupId?: string, dropId?: string) => {
    const data = await api<{ expiresAt: string }>("/api/seats/lock", {
      method: "POST",
      body: { tripId, seatTemplateIds: ids, pickupId, dropId },
    });
    seatIds.current = ids;
    points.current = { pickupId, dropId };
    setExpiresAt(data.expiresAt);
    setSecondsRemaining(Math.max(0, Math.ceil((Date.parse(data.expiresAt) - Date.now()) / 1000)));
    return data;
  }, [tripId]);

  const updateExpiry = useCallback((nextExpiresAt: string) => {
    setExpiresAt(nextExpiresAt);
    setSecondsRemaining(Math.max(0, Math.ceil((Date.parse(nextExpiresAt) - Date.now()) / 1000)));
  }, []);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0) {
        clearInterval(timer);
        const ids = seatIds.current;
        seatIds.current = [];
        void unlockSeats(ids).finally(() => onExpiredRef.current?.());
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, unlockSeats]);

  useEffect(() => () => {
    if (cleanupOnUnmountRef.current && seatIds.current.length) void unlockSeats(seatIds.current);
  }, [unlockSeats]);

  return {
    lockSeats,
    updateExpiry,
    unlockSeats,
    expiresAt,
    secondsRemaining,
    formatCountdown: formatSeatLockCountdown(secondsRemaining),
    lockDurationMinutes: SEAT_LOCK_MINUTES,
  };
}
