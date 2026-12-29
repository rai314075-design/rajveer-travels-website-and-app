export const HISTORY_DELETE_ERROR = "You can delete this booking history 2 days after the journey ends";
export const HISTORY_DELETE_STATUSES = ["COMPLETED", "BOARDED", "CONFIRMED", "CANCELLED", "REFUNDED", "EXPIRED", "FAILED"] as const;

type HistoryBooking = { status: string };
type HistoryTrip = { arrivalTime?: Date | string | null; departureTime?: Date | string | null };

export function getHistoryDeleteEligibility(booking: HistoryBooking, trip: HistoryTrip, now: Date) {
  const arrival = trip.arrivalTime ? new Date(trip.arrivalTime) : null;
  const departure = trip.departureTime ? new Date(trip.departureTime) : null;
  const eligibleAt = arrival && Number.isFinite(arrival.getTime())
    ? new Date(arrival.getTime() + 48 * 60 * 60 * 1000)
    : departure && Number.isFinite(departure.getTime())
      ? new Date(departure.getTime() + 3 * 24 * 60 * 60 * 1000)
      : null;
  const statusCanBeHidden = HISTORY_DELETE_STATUSES.includes(booking.status as (typeof HISTORY_DELETE_STATUSES)[number]);

  return {
    eligible: statusCanBeHidden && eligibleAt !== null && now.getTime() > eligibleAt.getTime(),
    eligibleAt,
    statusCanBeHidden,
  };
}
