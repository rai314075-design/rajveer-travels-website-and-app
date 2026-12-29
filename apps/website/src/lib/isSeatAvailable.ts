import { Prisma, type ReservationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Db = typeof prisma | Prisma.TransactionClient;
const blockingBookingStatuses = ["CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "BOARDED"] as const;
export const seatIntervalsOverlap = (from: number | null, to: number | null, newFrom: number, newTo: number) =>
  from === null || to === null || (newFrom < to && newTo > from);

export type SeatBlocker = { fromKm: number | null; toKm: number | null; kind: "BOOKED" | "HELD"; expiresAt?: Date | null };
export type SeatAvailabilityQueryTimer = <T>(name: string, run: () => Promise<T>) => Promise<T>;

export async function getSeatBlockers(
  tripId: string,
  seatNumber: string,
  options: { db?: Db; ignoreUserId?: string; ignoreBookingId?: string; now?: Date } = {},
): Promise<SeatBlocker[]> {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  // Transaction clients use one PostgreSQL connection. Keep these reads sequential
  // so node-postgres never receives overlapping queries on that connection.
  const bookingSeats = await db.bookingSeat.findMany({
    where: { tripId, seatNumber, booking: { status: { in: [...blockingBookingStatuses] }, ...(options.ignoreBookingId ? { id: { not: options.ignoreBookingId } } : {}) } },
    select: { fromKm: true, toKm: true },
  });
  const reservations = await db.seatReservation.findMany({
    where: {
      scheduleId: tripId,
      seatTemplate: { seatNumber },
      OR: [
        { status: { in: ["LOCKED", "PAYMENT_PENDING"] as ReservationStatus[] }, lockedUntil: { gt: now }, ...(options.ignoreUserId ? { lockedByUserId: { not: options.ignoreUserId } } : {}) },
        { status: "BOOKED", booking: { is: { status: { in: [...blockingBookingStatuses] }, ...(options.ignoreBookingId ? { id: { not: options.ignoreBookingId } } : {}) } } },
      ],
    },
    select: { fromKm: true, toKm: true, lockedByUserId: true, status: true, lockedUntil: true },
  });
  const legacy = await db.seat.findFirst({
    where: { tripId, seatNumber, status: { in: ["BOOKED", "LOCKED"] }, ...(options.ignoreBookingId ? { bookingId: { not: options.ignoreBookingId } } : {}) },
    select: { status: true, lockedUntil: true, booking: { select: { status: true } } },
  });
  const blockers: SeatBlocker[] = [
    ...bookingSeats.map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: "BOOKED" as const })),
    ...reservations.filter((row) => row.lockedByUserId !== options.ignoreUserId).map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: row.status === "BOOKED" ? "BOOKED" as const : "HELD" as const, expiresAt: row.status === "BOOKED" ? null : row.lockedUntil })),
  ];
  if (legacy?.status === "LOCKED" && legacy.lockedUntil && legacy.lockedUntil > now) blockers.push({ fromKm: null, toKm: null, kind: "HELD", expiresAt: legacy.lockedUntil });
  if (legacy?.status === "BOOKED" && (!legacy.booking?.status || blockingBookingStatuses.includes(legacy.booking.status as typeof blockingBookingStatuses[number]))) blockers.push({ fromKm: null, toKm: null, kind: "BOOKED" });
  const distinct = new Map<string, SeatBlocker>();
  for (const blocker of blockers) distinct.set(`${blocker.kind}:${blocker.fromKm}:${blocker.toKm}:${blocker.expiresAt?.toISOString() ?? ""}`, blocker);
  return [...distinct.values()];
}

/** Batched blocker lookup returning identical distinct blockers as getSeatBlockers. */
export async function getSeatBlockersByNumber(
  tripId: string,
  seatNumbers: string[],
  options: { db?: Db; ignoreUserId?: string; ignoreBookingId?: string; now?: Date } = {},
): Promise<Map<string, SeatBlocker[]>> {
  const uniqueSeatNumbers = [...new Set(seatNumbers)];
  const result = new Map<string, SeatBlocker[]>(uniqueSeatNumbers.map((seatNumber) => [seatNumber, []]));
  if (!uniqueSeatNumbers.length) return result;

  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  // Keep reads sequential so PrismaPg never receives overlapping queries on one connection.
  const bookingSeats = await db.bookingSeat.findMany({
    where: {
      tripId,
      seatNumber: { in: uniqueSeatNumbers },
      booking: {
        status: { in: [...blockingBookingStatuses] },
        ...(options.ignoreBookingId ? { id: { not: options.ignoreBookingId } } : {}),
      },
    },
    select: { seatNumber: true, fromKm: true, toKm: true },
  });
  const reservations = await db.seatReservation.findMany({
    where: {
      scheduleId: tripId,
      seatTemplate: { seatNumber: { in: uniqueSeatNumbers } },
      OR: [
        {
          status: { in: ["LOCKED", "PAYMENT_PENDING"] as ReservationStatus[] },
          lockedUntil: { gt: now },
          ...(options.ignoreUserId ? { lockedByUserId: { not: options.ignoreUserId } } : {}),
        },
        {
          status: "BOOKED",
          booking: {
            is: {
              status: { in: [...blockingBookingStatuses] },
              ...(options.ignoreBookingId ? { id: { not: options.ignoreBookingId } } : {}),
            },
          },
        },
      ],
    },
    select: { fromKm: true, toKm: true, lockedByUserId: true, status: true, lockedUntil: true, seatTemplate: { select: { seatNumber: true } } },
  });
  const legacySeats = await db.seat.findMany({
    where: {
      tripId,
      seatNumber: { in: uniqueSeatNumbers },
      status: { in: ["BOOKED", "LOCKED"] },
      ...(options.ignoreBookingId ? { bookingId: { not: options.ignoreBookingId } } : {}),
    },
    select: { seatNumber: true, status: true, lockedUntil: true, booking: { select: { status: true } } },
  });

  const bookingBySeat = new Map<string, typeof bookingSeats>();
  for (const row of bookingSeats) {
    const list = bookingBySeat.get(row.seatNumber);
    if (list) list.push(row);
    else bookingBySeat.set(row.seatNumber, [row]);
  }
  const reservationsBySeat = new Map<string, typeof reservations>();
  for (const row of reservations) {
    if (row.lockedByUserId === options.ignoreUserId) continue;
    const seatNumber = row.seatTemplate.seatNumber;
    const list = reservationsBySeat.get(seatNumber);
    if (list) list.push(row);
    else reservationsBySeat.set(seatNumber, [row]);
  }
  const legacyBySeat = new Map<string, (typeof legacySeats)[number]>();
  for (const row of legacySeats) {
    if (!legacyBySeat.has(row.seatNumber)) legacyBySeat.set(row.seatNumber, row);
  }

  for (const seatNumber of uniqueSeatNumbers) {
    const blockers: SeatBlocker[] = [
      ...(bookingBySeat.get(seatNumber) ?? []).map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: "BOOKED" as const })),
      ...(reservationsBySeat.get(seatNumber) ?? []).map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: row.status === "BOOKED" ? "BOOKED" as const : "HELD" as const, expiresAt: row.status === "BOOKED" ? null : row.lockedUntil })),
    ];
    const legacy = legacyBySeat.get(seatNumber);
    if (legacy?.status === "LOCKED" && legacy.lockedUntil && legacy.lockedUntil > now) blockers.push({ fromKm: null, toKm: null, kind: "HELD", expiresAt: legacy.lockedUntil });
    if (legacy?.status === "BOOKED" && (!legacy.booking?.status || blockingBookingStatuses.includes(legacy.booking.status as typeof blockingBookingStatuses[number]))) blockers.push({ fromKm: null, toKm: null, kind: "BOOKED" });
    const distinct = new Map<string, SeatBlocker>();
    for (const blocker of blockers) distinct.set(`${blocker.kind}:${blocker.fromKm}:${blocker.toKm}:${blocker.expiresAt?.toISOString() ?? ""}`, blocker);
    result.set(seatNumber, [...distinct.values()]);
  }
  return result;
}

/** Single server side overlap rule used by search, seat layouts, locks and payment confirmation. */
export async function isSeatAvailable(
  tripId: string,
  seatNumber: string,
  fromKm: number,
  toKm: number,
  options: { db?: Db; ignoreUserId?: string; ignoreBookingId?: string; now?: Date } = {},
): Promise<boolean> {
  if (!Number.isFinite(fromKm) || !Number.isFinite(toKm) || toKm <= fromKm) return false;
  const now = options.now ?? new Date();
  const blockers = await getSeatBlockers(tripId, seatNumber, options);
  return !blockers.some((blocker) => seatIntervalsOverlap(blocker.fromKm, blocker.toKm, fromKm, toKm));
}

/** Batched search-only availability check with the same interval rules as isSeatAvailable. */
export async function getSeatAvailabilityByNumber(tripId: string, seatNumbers: string[], fromKm: number, toKm: number, now = new Date(), timeQuery?: SeatAvailabilityQueryTimer) {
  const uniqueSeatNumbers = [...new Set(seatNumbers)];
  const result = new Map(uniqueSeatNumbers.map((seatNumber) => [seatNumber, false]));
  if (!uniqueSeatNumbers.length || !Number.isFinite(fromKm) || !Number.isFinite(toKm) || toKm <= fromKm) return result;

  // PrismaPg may reuse a single pg client; serialize these reads to avoid
  // overlapping client.query() calls under the connection pool.
  const runQuery = timeQuery ?? ((_name, run) => run());
  const bookingSeats = await runQuery("bookingSeat.findMany", () => prisma.bookingSeat.findMany({
      where: { tripId, seatNumber: { in: uniqueSeatNumbers }, booking: { status: { in: [...blockingBookingStatuses] } } },
      select: { seatNumber: true, fromKm: true, toKm: true },
    }));
  const reservations = await runQuery("seatReservation.findMany", () => prisma.seatReservation.findMany({
      where: {
        scheduleId: tripId,
        seatTemplate: { seatNumber: { in: uniqueSeatNumbers } },
        OR: [
          { status: { in: ["LOCKED", "PAYMENT_PENDING"] as ReservationStatus[] }, lockedUntil: { gt: now } },
          { status: "BOOKED", booking: { is: { status: { in: [...blockingBookingStatuses] } } } },
        ],
      },
      select: { fromKm: true, toKm: true, status: true, lockedUntil: true, seatTemplate: { select: { seatNumber: true } } },
    }));
  const legacySeats = await runQuery("seat.findMany", () => prisma.seat.findMany({
      where: { tripId, seatNumber: { in: uniqueSeatNumbers }, status: { in: ["BOOKED", "LOCKED"] } },
      select: { seatNumber: true, status: true, lockedUntil: true, booking: { select: { status: true } } },
    }));

  const bookingBySeat = new Map<string, typeof bookingSeats>();
  for (const bookingSeat of bookingSeats) bookingBySeat.set(bookingSeat.seatNumber, [...(bookingBySeat.get(bookingSeat.seatNumber) ?? []), bookingSeat]);
  const reservationsBySeat = new Map<string, typeof reservations>();
  for (const reservation of reservations) {
    const seatNumber = reservation.seatTemplate.seatNumber;
    reservationsBySeat.set(seatNumber, [...(reservationsBySeat.get(seatNumber) ?? []), reservation]);
  }
  const legacyBySeat = new Map(legacySeats.map((seat) => [seat.seatNumber, seat]));

  for (const seatNumber of uniqueSeatNumbers) {
    const blockers: SeatBlocker[] = [
      ...(bookingBySeat.get(seatNumber) ?? []).map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: "BOOKED" as const })),
      ...(reservationsBySeat.get(seatNumber) ?? []).map((row) => ({ fromKm: row.fromKm === null ? null : Number(row.fromKm), toKm: row.toKm === null ? null : Number(row.toKm), kind: row.status === "BOOKED" ? "BOOKED" as const : "HELD" as const, expiresAt: row.status === "BOOKED" ? null : row.lockedUntil })),
    ];
    const legacy = legacyBySeat.get(seatNumber);
    if (legacy?.status === "LOCKED" && legacy.lockedUntil && legacy.lockedUntil > now) blockers.push({ fromKm: null, toKm: null, kind: "HELD", expiresAt: legacy.lockedUntil });
    if (legacy?.status === "BOOKED" && (!legacy.booking?.status || blockingBookingStatuses.includes(legacy.booking.status as typeof blockingBookingStatuses[number]))) blockers.push({ fromKm: null, toKm: null, kind: "BOOKED" });
    result.set(seatNumber, !blockers.some((blocker) => seatIntervalsOverlap(blocker.fromKm, blocker.toKm, fromKm, toKm)));
  }
  return result;
}
