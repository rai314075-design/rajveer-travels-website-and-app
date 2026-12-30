export function bookingJourneyDetailsWhere(userId: string, bookingId?: string) {
  return { userId, status: { not: "FAILED" as const }, ...(bookingId ? { id: bookingId } : {}) };
}

export function mapJourneyBookingStatus(status: string): string {
  if (status === "CANCELLATION_REQUESTED") return "CONFIRMED";
  if (status === "REFUND_PROCESSING") return "CANCELLED";
  return status;
}
