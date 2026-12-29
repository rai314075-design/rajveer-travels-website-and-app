export const TRIP_ARRIVAL_DELETE_MESSAGE = "This trip can be deleted after it reaches its destination";

export function getTripDeletionReason(arrivalTime: Date, now = new Date()) {
  return arrivalTime < now ? null : `Available after arrival at ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(arrivalTime)}`;
}
