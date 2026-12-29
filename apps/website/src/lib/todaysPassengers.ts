import { createHash } from "node:crypto";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ownedBookingWhere, ownedBusWhere, ownedRouteWhere, ownedTripWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
import { conductorBusinessDate } from "@/lib/conductorDate";

export const PASSENGER_PAGE_SIZE_DEFAULT = 50;
export const PASSENGER_PAGE_SIZE_MAX = 200;
export const CONDUCTOR_PASSENGER_WINDOW = {
  beforeDepartureMs: 3 * 60 * 60 * 1000,
  afterDepartureMs: 2 * 60 * 60 * 1000,
} as const;

export function isWithinConductorPassengerWindow(departureTime: Date, now = new Date()) {
  return now.getTime() >= departureTime.getTime() - CONDUCTOR_PASSENGER_WINDOW.beforeDepartureMs
    && now.getTime() <= departureTime.getTime() + CONDUCTOR_PASSENGER_WINDOW.afterDepartureMs;
}

const optionalRecordId = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().refine(isValidRecordId, "Invalid record ID").optional(),
);

export const passengerQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  operatorId: optionalRecordId,
  busId: optionalRecordId,
  routeId: optionalRecordId,
  tripId: optionalRecordId,
  search: z.string().trim().max(100).optional(),
  boarded: z.enum(["all", "boarded", "not_boarded"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(PASSENGER_PAGE_SIZE_MAX).default(PASSENGER_PAGE_SIZE_DEFAULT),
}).strict();

export type PassengerQuery = z.infer<typeof passengerQuerySchema>;
export type PassengerActor = { id: string; role: Role; assignedBusIds?: string[] };
type JsonPoint = { name?: unknown; city?: unknown } | null;
type PassengerDetail = { name?: unknown; phone?: unknown; email?: unknown; seatNumber?: unknown };

export function currentIstDate() {
  return conductorBusinessDate();
}

export function istDayRange(date: string) {
  const start = new Date(`${date}T00:00:00+05:30`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

export function getPassengerSessionFingerprint(request: Request) {
  const authorization = request.headers.get("authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookieToken = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith("__Host-rt_session="))?.slice("__Host-rt_session=".length);
  const token = bearer || cookieToken;
  return token ? createHash("sha256").update(token).digest("hex") : null;
}

export async function auditPassengerListLoad(input: {
  request: Request;
  actor: PassengerActor;
  date: string;
  scope: Pick<PassengerQuery, "operatorId" | "busId" | "routeId" | "tripId">;
}) {
  const sessionFingerprint = getPassengerSessionFingerprint(input.request);
  if (!sessionFingerprint) return;
  await prisma.auditLog.upsert({
    where: { sessionFingerprint },
    create: {
      sessionFingerprint,
      actorId: input.actor.id,
      action: "TODAYS_PASSENGERS_VIEW",
      targetId: input.date,
      after: {
        role: input.actor.role,
        scope: input.scope,
        ip: input.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? input.request.headers.get("x-real-ip"),
      },
    },
    update: {},
  });
}

export function buildTripWhere(input: {
  actor: PassengerActor;
  query: PassengerQuery;
  window?: { now: Date };
}): Prisma.TripWhereInput {
  const tripWhere: Prisma.TripWhereInput = {
    deletedAt: null,
    AND: [{ bus: { isActive: true, deletedAt: null } }, ownedTripWhere(input.actor)],
    ...ownedTripWhere(input.actor),
    ...(input.query.tripId ? { id: input.query.tripId } : {}),
    ...(input.query.busId ? { busId: input.query.busId } : {}),
    ...(input.query.routeId ? { routeId: input.query.routeId } : {}),
    ...(input.actor.role === "SUPER_ADMIN" && input.query.operatorId ? { bus: { ownerId: input.query.operatorId } } : {}),
  };
  if (input.window) {
    tripWhere.departureTime = {
      gte: new Date(input.window.now.getTime() - CONDUCTOR_PASSENGER_WINDOW.beforeDepartureMs),
      lte: new Date(input.window.now.getTime() + CONDUCTOR_PASSENGER_WINDOW.afterDepartureMs),
    };
  } else {
    const { start, end } = istDayRange(input.query.date ?? currentIstDate());
    tripWhere.departureTime = { gte: start, lt: end };
  }
  if (input.actor.role === "CONDUCTOR") {
    tripWhere.busId = { in: input.actor.assignedBusIds ?? [] };
  }
  return tripWhere;
}

function stringValue(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function snapshotName(value: unknown, fallback: string) {
  const point = value as JsonPoint;
  const name = stringValue(point?.name);
  const city = stringValue(point?.city);
  return [name, city].filter(Boolean).join(", ") || fallback;
}

function detailsFromJson(value: unknown): PassengerDetail[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is PassengerDetail => Boolean(item && typeof item === "object"));
}

export function maskPassengerPhone(value: string | null) {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 5) return "*".repeat(Math.max(4, digits.length));
  return `${digits.slice(0, 2)}${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}`;
}

export async function getPassengerFilterOptions(actor: PassengerActor) {
  const [buses, routes, operators] = await Promise.all([
    prisma.bus.findMany({ where: { ...ownedBusWhere(actor), isActive: true, deletedAt: null }, orderBy: { busNumber: "asc" }, select: { id: true, busNumber: true } }),
    prisma.route.findMany({ where: { ...ownedRouteWhere(actor), isActive: true }, orderBy: { source: "asc" }, select: { id: true, source: true, destination: true } }),
    actor.role === "SUPER_ADMIN"
      ? prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  return { buses, routes, operators };
}

export async function loadTodaysPassengers(input: {
  actor: PassengerActor;
  query: PassengerQuery;
  window?: { now: Date };
  allRows?: boolean;
}) {
  const trips = await prisma.trip.findMany({
    where: buildTripWhere(input),
    orderBy: { departureTime: "asc" },
    select: {
      id: true,
      departureTime: true,
      bus: {
        select: {
          id: true,
          busNumber: true,
          totalSeats: true,
          ownerId: true,
          owner: { select: { id: true, name: true, email: true } },
        },
      },
      route: { select: { id: true, source: true, destination: true, pickupPoint: true, dropPoint: true } },
      _count: { select: { seats: true } },
    },
  });
  const tripIds = trips.map((trip) => trip.id);
  if (tripIds.length === 0) {
    return { rows: [], trips: [], page: input.query.page, pageSize: input.query.pageSize, totalRows: 0, totalPages: 0, cancelledOrRefundedCount: 0 };
  }

  const bookingScope: Prisma.BookingWhereInput = {
    tripId: { in: tripIds },
    ...ownedBookingWhere(input.actor),
  };
  const [seatRows, inactiveBookings] = await Promise.all([
    prisma.bookingSeat.findMany({
      where: {
        booking: {
          ...bookingScope,
          status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] },
          paymentStatus: "PAID",
          payment: { is: { status: "PAID" } },
          bookingCode: { not: null },
        },
      },
      orderBy: [{ tripId: "asc" }, { seatNumber: "asc" }],
      include: {
        booking: {
          select: {
            id: true,
            tripId: true,
            bookingCode: true,
            ticketCode: true,
            status: true,
            totalAmount: true,
            passengers: true,
            passengerInfo: true,
            contactEmail: true,
            contactPhone: true,
            pickupSnapshot: true,
            dropSnapshot: true,
            boardedAt: true,
            boardedBy: true,
            user: { select: { name: true, email: true, phone: true } },
            boardingRecords: { select: { seatNumber: true, boardedAt: true, boardedBy: true } },
          },
        },
      },
    }),
    prisma.booking.findMany({
      where: {
        ...bookingScope,
        status: { in: ["CANCELLED", "REFUNDED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING"] },
      },
      select: { id: true, tripId: true },
    }),
  ]);

  const tripById = new Map(trips.map((trip) => [trip.id, trip]));
  const allRows = seatRows.map((seatRow) => {
    const booking = seatRow.booking;
    const trip = tripById.get(booking.tripId)!;
    const passengerInfo = booking.passengerInfo as { passengerDetails?: unknown } | null;
    const passengerDetails = [
      ...detailsFromJson(booking.passengers),
      ...detailsFromJson(passengerInfo?.passengerDetails),
    ];
    const detail = passengerDetails.find((item) => item.seatNumber === seatRow.seatNumber);
    const boarding = booking.boardingRecords.find((record) => record.seatNumber === seatRow.seatNumber);
    const legacyBoarded = !booking.boardingRecords.length && Boolean(booking.boardedAt || booking.status === "BOARDED");
    const boardedAt = boarding?.boardedAt ?? (legacyBoarded ? booking.boardedAt : null);
    return {
      bookingId: booking.id,
      ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
      passengerName: stringValue(detail?.name, booking.user.name),
      phone: stringValue(detail?.phone, booking.contactPhone ?? booking.user.phone ?? "") || null,
      email: stringValue(detail?.email, booking.contactEmail ?? booking.user.email ?? "") || null,
      seatNumber: seatRow.seatNumber,
      pickupDistanceKm: seatRow.fromKm === null ? 0 : Number(seatRow.fromKm),
      pickupPoint: snapshotName(booking.pickupSnapshot, trip.route.pickupPoint ?? trip.route.source),
      dropPoint: snapshotName(booking.dropSnapshot, trip.route.dropPoint ?? trip.route.destination),
      farePaid: Number(seatRow.total),
      boarded: Boolean(boardedAt),
      boardedAt: boardedAt?.toISOString() ?? null,
      boardedBy: boarding?.boardedBy ?? (legacyBoarded ? booking.boardedBy : null),
      trip: {
        id: trip.id,
        departureTime: trip.departureTime.toISOString(),
        bus: { id: trip.bus.id, busNumber: trip.bus.busNumber, totalSeats: trip.bus.totalSeats, operatorId: trip.bus.ownerId, operatorName: trip.bus.owner.name },
        route: { id: trip.route.id, source: trip.route.source, destination: trip.route.destination },
      },
    };
  });

  const search = input.query.search?.toLocaleLowerCase();
  const filteredRows = allRows.filter((row) => {
    if (input.query.boarded === "boarded" && !row.boarded) return false;
    if (input.query.boarded === "not_boarded" && row.boarded) return false;
    if (!search) return true;
    return row.passengerName.toLocaleLowerCase().includes(search)
      || row.seatNumber.toLocaleLowerCase().includes(search)
      || row.ticketCode.toLocaleLowerCase().includes(search);
  });
  const offset = (input.query.page - 1) * input.query.pageSize;
  const rows = input.allRows ? filteredRows : filteredRows.slice(offset, offset + input.query.pageSize);
  const boardedByTrip = new Map<string, number>();
  const soldByTrip = new Map<string, number>();
  for (const row of allRows) {
    soldByTrip.set(row.trip.id, (soldByTrip.get(row.trip.id) ?? 0) + 1);
    if (row.boarded) boardedByTrip.set(row.trip.id, (boardedByTrip.get(row.trip.id) ?? 0) + 1);
  }
  const cancelledByTrip = new Map<string, number>();
  for (const booking of inactiveBookings) cancelledByTrip.set(booking.tripId, (cancelledByTrip.get(booking.tripId) ?? 0) + 1);
  const summaries = trips.map((trip) => {
    const seatsSold = soldByTrip.get(trip.id) ?? 0;
    const boardedCount = boardedByTrip.get(trip.id) ?? 0;
    return {
      id: trip.id,
      departureTime: trip.departureTime.toISOString(),
      bus: { id: trip.bus.id, busNumber: trip.bus.busNumber, totalSeats: trip.bus.totalSeats, operatorId: trip.bus.ownerId, operatorName: trip.bus.owner.name },
      route: { id: trip.route.id, source: trip.route.source, destination: trip.route.destination },
      seatsSold,
      totalSeats: trip.bus.totalSeats || trip._count.seats,
      boardedCount,
      remainingCount: Math.max(0, seatsSold - boardedCount),
      cancelledOrRefundedCount: cancelledByTrip.get(trip.id) ?? 0,
    };
  });

  return {
    rows,
    trips: summaries,
    page: input.query.page,
    pageSize: input.query.pageSize,
    totalRows: filteredRows.length,
    totalPages: Math.ceil(filteredRows.length / input.query.pageSize),
    cancelledOrRefundedCount: inactiveBookings.length,
  };
}
