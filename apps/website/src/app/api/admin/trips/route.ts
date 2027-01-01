import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { z } from "zod";
import { ownedTripWhere } from "@/lib/ownership";
import { calculateMinPrice } from "@/lib/calculateFare";
import { readRouteStops, syncBusRoutePoints } from "@/lib/routeStops";
import { logRedactedError } from "@rajveer/shared";
import { deleteTripForAdmin } from "@/lib/adminDeletion";
export const dynamic = "force-dynamic";


const tripSchema = z.object({
  busId: z.string(),
  routeId: z.string(),
  vehicleId: z.string().min(1),
  travelDate: z.string(), // ISO date, e.g. "2026-10-05"
  departureTime: z.string(), // full ISO datetime
  arrivalTime: z.string(), // full ISO datetime
  baseFare: z.coerce.number().positive().optional(),
  fare: z.coerce.number().positive().optional(),
}).refine((value) => value.baseFare !== undefined || value.fare !== undefined, {
  message: "Base fare per seat is required",
  path: ["baseFare"],
});

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const trips = await prisma.trip.findMany({
    // Past trips are exposed through /api/admin/expired-buses instead of the
    // active schedule so the two admin sections cannot show the same trip.
    where: { isActive: true, deletedAt: null, departureTime: { gte: new Date() }, AND: [{ bus: { deletedAt: null } }, ownedTripWhere(guard.user)] },
    select: {
      id: true,
      busId: true,
      routeId: true,
      departureTime: true,
      arrivalTime: true,
      travelDate: true,
      fare: true,
      isActive: true,
      createdAt: true,
      vehicleId: true,
      bus: {
        select: {
          id: true,
          operator: true,
          busNumber: true,
          type: true,
          totalSeats: true,
          description: true,
          isActive: true,
          amenities: true,
          ownerPhone: true,
          isSoldOut: true,
          soldOutAt: true,
          createdAt: true,
        },
      },
      route: {
        select: {
          id: true,
          source: true,
          destination: true,
          pickupPoint: true,
          dropPoint: true,
          distanceKm: true,
          durationMins: true,
          isActive: true,
          createdAt: true,
        },
      },
    },
    orderBy: { departureTime: "asc" },
  });

  return NextResponse.json(trips);
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  try {
  const body = await req.json().catch(() => null);
  const parsed = tripSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const travelDate = new Date(`${parsed.data.travelDate}T00:00:00.000Z`);
  const departure = new Date(parsed.data.departureTime);
  let arrival = new Date(parsed.data.arrivalTime);
  if (Number.isNaN(travelDate.getTime()) || Number.isNaN(departure.getTime()) || Number.isNaN(arrival.getTime())) {
    return NextResponse.json({ error: "Enter a valid travel date and departure and arrival times." }, { status: 400 });
  }
  if (departure <= new Date()) {
    return NextResponse.json({ error: "The departure time must be in the future for the trip to appear in Book a bus." }, { status: 400 });
  }
  // The form collects the time of day on one date. When arrival is earlier
  // than departure, the service arrives the following day.
  if (arrival <= departure) arrival = new Date(arrival.getTime() + 24 * 60 * 60 * 1000);

  const bus = await prisma.bus.findFirst({ where: { id: parsed.data.busId, isActive: true, ...(guard.user.role === "SUPER_ADMIN" ? {} : { ownerId: guard.user.id }) } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });

  const route = await prisma.route.findFirst({ where: { id: parsed.data.routeId, isActive: true, ...(guard.user.role === "SUPER_ADMIN" ? {} : { ownerId: guard.user.id }) }, select: { id: true, source: true, destination: true, distanceKm: true, pickupPoint: true, dropPoint: true, stops: true, isActive: true } });
  if (!route || !route.isActive) return NextResponse.json({ error: "The selected route is no longer available. Refresh the page and choose an active route." }, { status: 404 });

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: parsed.data.vehicleId, isActive: true, ...(guard.user.role === "SUPER_ADMIN" ? {} : { ownerId: guard.user.id }) },
    include: { seatTemplates: true },
  });

  if (!vehicle) {
    return NextResponse.json({ error: "Vehicle layout not found" }, { status: 404 });
  }
  if (vehicle.name.trim().toLowerCase() !== bus.busNumber.trim().toLowerCase()) {
    return NextResponse.json({ error: "Choose a seat layout created for this bus" }, { status: 400 });
  }

  // Validate seat numbers up front so admins get a clear message instead of a
  // confusing 409 from the database unique constraint.
  const seenSeatNumbers = new Set<string>();
  const duplicateSeatNumbers = new Set<string>();
  for (const template of vehicle.seatTemplates) {
    const normalizedSeatNumber = template.seatNumber.trim().toUpperCase();
    if (seenSeatNumbers.has(normalizedSeatNumber)) {
      duplicateSeatNumbers.add(template.seatNumber);
    } else {
      seenSeatNumbers.add(normalizedSeatNumber);
    }
  }
  if (duplicateSeatNumbers.size > 0) {
    const count = duplicateSeatNumbers.size;
    return NextResponse.json({
      error: `Your vehicle has ${count} duplicate seat number${count === 1 ? "" : "s"}: ${[...duplicateSeatNumbers].join(", ")}. Each seat number must be unique across all decks. Fix the layout first, then try scheduling again.`,
    }, { status: 409 });
  }

  // Proactively check for overlapping trips on the same bus so admins get a
  // clear 409 instead of a database unique-constraint error.
  const overlappingTrip = await prisma.trip.findFirst({
    where: {
      busId: parsed.data.busId,
      isActive: true,
      departureTime: { lt: arrival },
      arrivalTime: { gt: departure },
    },
  });
  if (overlappingTrip) {
    return NextResponse.json(
      {
        error:
          "This bus already has an active trip scheduled during this time window. Choose a different departure/arrival time or a different bus.",
      },
      { status: 409 }
    );
  }

  try {
    const trip = await prisma.$transaction(async (tx) => {
      const routeStops = readRouteStops(route.stops, route.source, route.destination, route.distanceKm, route.pickupPoint, route.dropPoint);
      await syncBusRoutePoints(tx, bus.id, routeStops);
      const createdTrip = await tx.trip.create({
        data: {
          busId: parsed.data.busId,
          routeId: parsed.data.routeId,
          travelDate,
          departureTime: departure,
          arrivalTime: arrival,
          fare: parsed.data.baseFare ?? parsed.data.fare!,
          baseFare: 799,
          vehicleId: vehicle.id,
          seats: {
            create: vehicle.seatTemplates.map((template) => ({
              seatNumber: template.seatNumber,
            })),
          },
        },
        include: { seats: true },
      });
      const pricingBus = await tx.bus.findUniqueOrThrow({ where: { id: parsed.data.busId }, include: { routePoints: true, specialFares: true } });
      const minPrice = await calculateMinPrice({ ...createdTrip, bus: pricingBus, route: { stops: routeStops }, vehicle });
      await tx.trip.update({ where: { id: createdTrip.id }, data: { minPrice } });
      await tx.tripJourneyState.create({
        data: { tripId: createdTrip.id, status: "UPCOMING" },
      });
      await tx.tripStatusHistory.create({
        data: {
          tripId: createdTrip.id,
          status: "UPCOMING",
          source: "ADMIN",
          actorId: guard.user.id,
          note: "Trip scheduled",
        },
      });
      return createdTrip;
    });

    return NextResponse.json(trip, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2003") {
      return NextResponse.json({ error: "The selected bus, route, or seat layout changed while scheduling. Refresh the page and try again." }, { status: 409 });
    }
    if (error && typeof error === "object" && "code" in error && (error.code === "P2021" || error.code === "P2022")) {
      logRedactedError("Trip scheduling requires unapplied Prisma migrations", error);
      return NextResponse.json({ error: "Trip scheduling is unavailable because the database is missing required updates. Deploy the latest Prisma migrations, then try again." }, { status: 503 });
    }
    // Check for P2002 duplicate key violation
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const errorMessage = (error as any).message || "";

      if (
        errorMessage.includes("tripId") &&
        errorMessage.includes("seatNumber")
      ) {
        return NextResponse.json(
          {
            error:
              "This seat layout contains duplicate seat numbers. The database rejected the trip creation. Open the vehicle layout editor, make each seat number unique across all decks, save the layout, and try again.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          error:
            "A unique constraint was violated while creating the trip. Please check that the bus, route, and seat layout are correct, then try again.",
        },
        { status: 409 }
      );
    }
    logRedactedError("Failed to create trip", error);
    return NextResponse.json({ error: "Could not schedule the trip. Please try again." }, { status: 500 });
  }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error.code === "P2021" || error.code === "P2022")) {
      logRedactedError("Trip scheduling requires unapplied Prisma migrations", error);
      return NextResponse.json({ error: "Trip scheduling is unavailable because the database is missing required updates. Deploy the latest Prisma migrations, then try again." }, { status: 503 });
    }
    logRedactedError("Failed to prepare trip", error);
    return NextResponse.json({ error: "Could not prepare the trip. Refresh the page and try again." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const tripId = new URL(req.url).searchParams.get("id");
  const url = new URL(req.url);
  if (tripId) {
    const result = await deleteTripForAdmin(tripId, guard.user);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, deletionType: result.deletionType });
  }
  if (url.searchParams.get("action") !== "bulk-expired") return NextResponse.json({ error: "Trip id is required" }, { status: 400 });
  const expired = await prisma.trip.findMany({
    where: { isActive: true, deletedAt: null, arrivalTime: { lt: new Date() }, AND: [{ bus: { deletedAt: null } }, ownedTripWhere(guard.user)] },
    select: { id: true },
  });
  let deletedCount = 0;
  let hardDeletedCount = 0;
  let softDeletedCount = 0;
  for (const trip of expired) {
    const result = await deleteTripForAdmin(trip.id, guard.user);
    if (result.ok) {
      deletedCount += 1;
      if (result.deletionType === "hard") hardDeletedCount += 1;
      else softDeletedCount += 1;
    }
  }
  return NextResponse.json({ success: true, deletedCount, hardDeletedCount, softDeletedCount });
}
