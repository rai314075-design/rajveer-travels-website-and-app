import { prisma } from "@/lib/prisma";
import { ownedTripWhere } from "@/lib/ownership";
import { writeAuditLog } from "@/lib/auditLog";
import type { Role } from "@prisma/client";
import { ownedBusWhere } from "@/lib/ownership";
import { TRIP_ARRIVAL_DELETE_MESSAGE } from "@/lib/tripDeleteRules";

export async function deleteTripForAdmin(tripId: string, actor: { id: string; role: Role }) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, deletedAt: null, AND: [ownedTripWhere(actor), { bus: { deletedAt: null } }] },
    include: {
      bus: { select: { busNumber: true } },
      route: { select: { source: true, destination: true } },
      _count: { select: { bookings: true, bookingSeats: true, conductors: true } },
      journeyState: { select: { status: true } },
      journeyEvents: { select: { status: true, source: true } },
    },
  });
  if (!trip) return { ok: false as const, status: 404, error: "Trip not found" };
  const now = new Date();
  if (trip.arrivalTime >= now) return { ok: false as const, status: 403, error: TRIP_ARRIVAL_DELETE_MESSAGE };

  const hasPreservedHistory = trip._count.bookings > 0
    || trip._count.bookingSeats > 0
    || trip._count.conductors > 0
    || (trip.journeyState !== null && trip.journeyState.status !== "UPCOMING")
    || trip.journeyEvents.some((event) => event.status !== "UPCOMING" || event.source !== "ADMIN");

  await prisma.$transaction(async (tx) => {
    if (hasPreservedHistory) {
      await tx.trip.update({ where: { id: tripId }, data: { deletedAt: now, isActive: false } });
    } else {
      await tx.seatReservation.deleteMany({ where: { scheduleId: tripId } });
      await tx.seat.deleteMany({ where: { tripId } });
      await tx.tripStatusHistory.deleteMany({ where: { tripId } });
      await tx.tripJourneyState.deleteMany({ where: { tripId } });
      await tx.trip.delete({ where: { id: tripId } });
    }
    await writeAuditLog(tx, {
      actorId: actor.id,
      action: hasPreservedHistory ? "TRIP_SOFT_DELETED" : "TRIP_DELETED",
      targetId: tripId,
      before: { busNumber: trip.bus.busNumber, source: trip.route.source, destination: trip.route.destination, arrivalTime: trip.arrivalTime.toISOString() },
      after: { deletedAt: now.toISOString(), deletionType: hasPreservedHistory ? "soft" : "hard" },
    });
  });
  return { ok: true as const, deletionType: hasPreservedHistory ? "soft" as const : "hard" as const };
}

export async function deleteBusForAdmin(busId: string, actor: { id: string; role: Role }) {
  const bus = await prisma.bus.findFirst({
    where: { id: busId, deletedAt: null, ...ownedBusWhere(actor) },
    select: {
      id: true,
      busNumber: true,
      ownerId: true,
      trips: {
        where: { isActive: true, deletedAt: null, OR: [{ departureTime: { gt: new Date() } }, { arrivalTime: { gt: new Date() } }] },
        select: { id: true, arrivalTime: true, route: { select: { destination: true } } },
        orderBy: { arrivalTime: "asc" },
        take: 1,
      },
    },
  });
  if (!bus) return { ok: false as const, status: 404, error: "Bus not found" };
  if (bus.trips.length > 0) {
    const trip = bus.trips[0];
    const availableAt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(trip.arrivalTime);
    return { ok: false as const, status: 403, error: `This bus can be deleted after its upcoming and running trips finish. Available after arrival at ${availableAt} in ${trip.route.destination}.` };
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.bus.update({ where: { id: bus.id }, data: { isActive: false, deletedAt: now } });
    await writeAuditLog(tx, {
      actorId: actor.id,
      action: "BUS_SOFT_DELETED",
      targetId: bus.id,
      before: { busNumber: bus.busNumber, ownerId: bus.ownerId },
      after: { isActive: false, deletedAt: now.toISOString(), deletionType: "soft" },
    });
  });
  return { ok: true as const };
}
