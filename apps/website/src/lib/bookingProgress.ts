import { safeReturnTo } from "@/lib/safeReturnTo";

export const BOOKING_PROGRESS_STORAGE_KEY = "rajveer-travels:booking-progress";

export type BookingProgress = {
  tripId: string;
  seatTemplateIds: string[];
  source: string;
  destination: string;
  date: string;
  pickupId?: string;
  dropId?: string;
};

export function saveBookingProgress(progress: BookingProgress) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(BOOKING_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
}

export function readBookingProgress(): BookingProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(BOOKING_PROGRESS_STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return null;
    const progress = value as Partial<BookingProgress>;
    if (typeof progress.tripId !== "string" || !Array.isArray(progress.seatTemplateIds) ||
      progress.seatTemplateIds.length > 6 || progress.seatTemplateIds.some((id) => typeof id !== "string") ||
      typeof progress.source !== "string" || typeof progress.destination !== "string" || typeof progress.date !== "string") return null;
    return progress as BookingProgress;
  } catch {
    return null;
  }
}

export function clearBookingProgress() {
  if (typeof window !== "undefined") window.sessionStorage.removeItem(BOOKING_PROGRESS_STORAGE_KEY);
}

export function bookingPhoneVerificationHref(returnTo: string): string {
  const safePath = safeReturnTo(returnTo);
  return `/profile?verification=phone&returnTo=${encodeURIComponent(safePath)}`;
}
