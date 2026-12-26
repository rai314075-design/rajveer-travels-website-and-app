import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export const HISTORY_RANGES = ["today", "week", "month", "year", "lifetime"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];
const INDIA_OFFSET_MINUTES = 330;

export function isHistoryRange(value: string | null): value is HistoryRange {
  return HISTORY_RANGES.includes(value as HistoryRange);
}

function indiaParts(date: Date) {
  const values = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return { year: Number(values.find((part) => part.type === "year")?.value), month: Number(values.find((part) => part.type === "month")?.value), day: Number(values.find((part) => part.type === "day")?.value) };
}

function indiaMidnightUtc(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day) - INDIA_OFFSET_MINUTES * 60_000);
}

export function getHistoryBounds(range: HistoryRange, now = new Date()) {
  if (range === "lifetime") return { start: null, end: now };
  const { year, month, day } = indiaParts(now);
  let start: Date;
  if (range === "today") start = indiaMidnightUtc(year, month, day);
  else if (range === "week") {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const mondayOffset = (weekday + 6) % 7;
    const monday = new Date(Date.UTC(year, month - 1, day - mondayOffset));
    start = indiaMidnightUtc(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
  } else if (range === "month") start = indiaMidnightUtc(year, month, 1);
  else start = indiaMidnightUtc(year, 1, 1);
  return { start, end: now };
}

// Assignment audit events provide intervals, including later unassignments. Legacy bus-level
// assignment history is used only where there is no per-trip assignment history for that pair.
function handledTripsCte(conductorId: string, start: Date | null, end: Date) {
return Prisma.sql`
WITH trip_events AS (
  SELECT al."targetId" AS "tripId", al."createdAt", al.id AS "eventId", al.action = 'TRIP_CONDUCTOR_ASSIGNED' AS assigned
  FROM "AuditLog" al
  WHERE al.action IN ('TRIP_CONDUCTOR_ASSIGNED', 'TRIP_CONDUCTOR_UNASSIGNED')
    AND COALESCE(al.after->>'conductorId', al.before->>'conductorId') = ${conductorId}
  UNION ALL
  SELECT tc."tripId", tc."createdAt", tc.id AS "eventId", TRUE
  FROM "TripConductor" tc
  WHERE tc."conductorId" = ${conductorId}
    AND NOT EXISTS (
      SELECT 1 FROM "AuditLog" al WHERE al.action IN ('TRIP_CONDUCTOR_ASSIGNED', 'TRIP_CONDUCTOR_UNASSIGNED')
        AND al."targetId" = tc."tripId" AND COALESCE(al.after->>'conductorId', al.before->>'conductorId') = tc."conductorId"
    )
), bus_events AS (
  SELECT al."targetId" AS "busId", al."createdAt", al.id AS "eventId", al.action = 'CONDUCTOR_ASSIGNED' AS assigned
  FROM "AuditLog" al
  WHERE al.action IN ('CONDUCTOR_ASSIGNED', 'CONDUCTOR_UNASSIGNED')
    AND COALESCE(al.after->>'conductorId', al.before->>'conductorId') = ${conductorId}
  UNION ALL
  SELECT bc."busId", bc."assignedAt" AS "createdAt", bc."conductorId" AS "eventId", TRUE
  FROM "BusConductor" bc
  WHERE bc."conductorId" = ${conductorId}
    AND NOT EXISTS (
      SELECT 1 FROM "AuditLog" al WHERE al.action IN ('CONDUCTOR_ASSIGNED', 'CONDUCTOR_UNASSIGNED')
        AND al."targetId" = bc."busId" AND COALESCE(al.after->>'conductorId', al.before->>'conductorId') = bc."conductorId"
    )
), handled AS (
  SELECT DISTINCT t.id, t."busId", t."routeId", t."departureTime"
  FROM "Trip" t
  WHERE t."isActive" = TRUE AND t."departureTime" <= ${end}
    AND (${start}::timestamptz IS NULL OR t."departureTime" >= ${start}::timestamptz)
    AND (
      EXISTS (
        SELECT 1 FROM trip_events te WHERE te."tripId" = t.id AND te."createdAt" <= t."departureTime"
        ORDER BY te."createdAt" DESC, te."eventId" DESC LIMIT 1
      ) AND (
        SELECT te.assigned FROM trip_events te WHERE te."tripId" = t.id AND te."createdAt" <= t."departureTime"
        ORDER BY te."createdAt" DESC, te."eventId" DESC LIMIT 1
      ) = TRUE
      OR NOT EXISTS (SELECT 1 FROM trip_events te WHERE te."tripId" = t.id)
        AND EXISTS (
          SELECT 1 FROM bus_events be WHERE be."busId" = t."busId" AND be."createdAt" <= t."departureTime"
          ORDER BY be."createdAt" DESC, be."eventId" DESC LIMIT 1
        ) AND (
          SELECT be.assigned FROM bus_events be WHERE be."busId" = t."busId" AND be."createdAt" <= t."departureTime"
          ORDER BY be."createdAt" DESC, be."eventId" DESC LIMIT 1
        ) = TRUE
    )
)
`;
}

export async function getHistorySummary(conductorId: string, range: HistoryRange) {
  const bounds = getHistoryBounds(range);
  const cte = handledTripsCte(conductorId, bounds.start, bounds.end);
  const [summary, breakdown] = await Promise.all([
    prisma.$queryRaw<Array<{ tripsHandled: bigint; busesHandled: bigint; ticketsChecked: bigint; seatsBoarded: bigint }>>(Prisma.sql`
      ${cte}
      SELECT COUNT(*) AS "tripsHandled", COUNT(DISTINCT h."busId") AS "busesHandled",
        (SELECT COUNT(DISTINCT sl."ticketCode") FROM "ScanLog" sl JOIN "Booking" b ON b.id = sl."bookingId" JOIN handled hh ON hh.id = b."tripId" WHERE sl."scannedBy" = ${conductorId}) AS "ticketsChecked",
        (SELECT COUNT(*) FROM "BoardingRecord" br JOIN "Booking" b ON b.id = br."bookingId" JOIN handled hh ON hh.id = b."tripId" WHERE br."boardedBy" = ${conductorId}) AS "seatsBoarded"
      FROM handled h`),
    range === "today" ? Promise.resolve([]) : prisma.$queryRaw<Array<{ bucket: Date; count: bigint }>>(Prisma.sql`
      ${cte}
      SELECT date_trunc(${range === "year" || range === "lifetime" ? "month" : "day"}, h."departureTime" AT TIME ZONE 'Asia/Kolkata') AS bucket, COUNT(*) AS count
      FROM handled h GROUP BY bucket ORDER BY bucket`),
  ]);
  const row = summary[0];
  return { range, start: bounds.start?.toISOString() ?? null, end: bounds.end.toISOString(), tripsHandled: Number(row?.tripsHandled ?? 0), busesHandled: Number(row?.busesHandled ?? 0), ticketsChecked: Number(row?.ticketsChecked ?? 0), seatsBoarded: Number(row?.seatsBoarded ?? 0), breakdown: breakdown.map((item) => ({ bucket: item.bucket.toISOString(), count: Number(item.count) })) };
}

export async function getHistoryTrips(conductorId: string, range: HistoryRange, cursor: { departureTime: Date; id: string } | null, limit = 20) {
  const bounds = getHistoryBounds(range);
  const cte = handledTripsCte(conductorId, bounds.start, bounds.end);
  return prisma.$queryRaw<Array<{ id: string; departureTime: Date; busNumber: string; source: string; destination: string; ticketsChecked: bigint }>>(Prisma.sql`
    ${cte}
    SELECT h.id, h."departureTime", bus."busNumber", route.source, route.destination,
      (SELECT COUNT(DISTINCT sl."ticketCode") FROM "ScanLog" sl JOIN "Booking" b ON b.id = sl."bookingId" WHERE b."tripId" = h.id AND sl."scannedBy" = ${conductorId}) AS "ticketsChecked"
    FROM handled h JOIN "Bus" bus ON bus.id = h."busId" JOIN "Route" route ON route.id = h."routeId"
    WHERE (${cursor?.departureTime ?? null}::timestamptz IS NULL OR h."departureTime" < ${cursor?.departureTime ?? null} OR (h."departureTime" = ${cursor?.departureTime ?? null} AND h.id < ${cursor?.id ?? null}))
    ORDER BY h."departureTime" DESC, h.id DESC LIMIT ${limit}`);
}

export async function getHandledTrip(conductorId: string, tripId: string) {
  const cte = handledTripsCte(conductorId, null, new Date());
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`${cte} SELECT id FROM handled WHERE id = ${tripId} LIMIT 1`);
  return rows.length > 0;
}
