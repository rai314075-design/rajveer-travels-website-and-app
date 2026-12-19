export const SEAT_LOCK_MINUTES = 2;
export const SEAT_PAYMENT_EXTENSION_MINUTES = 3;

export function formatSeatLockCountdown(seconds: number): string {
  const remaining = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
}
