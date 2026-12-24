export type CheckingWindow = { opensAt: Date; closesAt: Date };
export type CheckingWindowState = "before" | "open" | "closed" | "invalid";

const BEFORE_DEPARTURE_MS = 3 * 60 * 60 * 1000;
const AFTER_DEPARTURE_MS = 2 * 60 * 60 * 1000;

/** Bus departure instants are persisted as UTC timestamps representing India local schedules. */
export function getCheckingWindow(departureDateTime: Date | string | null | undefined): CheckingWindow | null {
  const departure = departureDateTime instanceof Date ? departureDateTime : departureDateTime ? new Date(departureDateTime) : null;
  if (!departure || !Number.isFinite(departure.getTime())) return null;
  return {
    opensAt: new Date(departure.getTime() - BEFORE_DEPARTURE_MS),
    closesAt: new Date(departure.getTime() + AFTER_DEPARTURE_MS),
  };
}

export function getCheckingWindowState(window: CheckingWindow | null, now: Date = new Date()): CheckingWindowState {
  if (!window || !Number.isFinite(now.getTime())) return "invalid";
  if (now.getTime() < window.opensAt.getTime()) return "before";
  if (now.getTime() > window.closesAt.getTime()) return "closed";
  return "open";
}

export function formatCheckingTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

export function getCheckingWindowMessage(window: CheckingWindow | null, state: CheckingWindowState): string {
  if (state === "invalid" || !window) return "Ticket checking is unavailable because this trip has no valid departure time.";
  if (state === "before") return `Ticket checking opens at ${formatCheckingTime(window.opensAt)} and closes at ${formatCheckingTime(window.closesAt)}.`;
  if (state === "closed") return `Ticket checking closed at ${formatCheckingTime(window.closesAt)}.`;
  return `Ticket checking is open and closes at ${formatCheckingTime(window.closesAt)}.`;
}
