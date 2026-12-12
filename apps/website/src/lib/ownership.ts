import type { Prisma, Role } from "@prisma/client";

type Actor = { id: string; role: Role };

// SUPER_ADMIN sees all rows; an operator's data is always scoped to its owner id.
export function ownedBusWhere(actor: Actor): Prisma.BusWhereInput {
  return actor.role === "SUPER_ADMIN" ? {} : { ownerId: actor.id };
}

export function ownedRouteWhere(actor: Actor): Prisma.RouteWhereInput {
  return actor.role === "SUPER_ADMIN" ? {} : { ownerId: actor.id };
}

export function ownedVehicleWhere(actor: Actor): Prisma.VehicleWhereInput {
  return actor.role === "SUPER_ADMIN" ? {} : { ownerId: actor.id };
}

export function ownedTripWhere(actor: Actor): Prisma.TripWhereInput {
  return actor.role === "SUPER_ADMIN" ? {} : { bus: { ownerId: actor.id } };
}

export function ownedBookingWhere(actor: Actor): Prisma.BookingWhereInput {
  return actor.role === "SUPER_ADMIN" ? {} : { trip: { bus: { ownerId: actor.id } } };
}
