import { getRedis } from "@/lib/redis";
import { logRedactedError } from "@rajveer/shared";

export type BookingRealtimeEvent = "seat_held" | "seat_released" | "seat_booked" | "payment_started" | "payment_success" | "payment_failed";

/** Publish trip-scoped events for the Socket.IO fan-out service. */
export async function publishBookingEvent(tripId: string, type: BookingRealtimeEvent, payload: Record<string, unknown>) {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.publish("rajveer:booking-events", JSON.stringify({ tripId, type, payload }));
  } catch (error) {
    // PostgreSQL remains authoritative; missing websocket delivery never rolls back a booking.
    logRedactedError("Unable to publish booking realtime event", error);
  }
}
