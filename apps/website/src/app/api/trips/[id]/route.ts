import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedTripWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { createPerfTiming } from "@/lib/perfTiming";
export const dynamic = "force-dynamic";


/**
 * GET /api/trips/[id]
 *
 * Returns trip details with bus, route, and seat information.
 * Used by the trip detail page for seat selection.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view trip details." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const perf = createPerfTiming("/api/trips/[id]");
  const trip = await perf.db("trip.findUnique", () => prisma.trip.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      busId: true,
      routeId: true,
      departureTime: true,
      arrivalTime: true,
      travelDate: true,
      fare: true,
      baseFare: true,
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
          registrationNumber: true,
          images: true,
          imageMetadata: true,
          cancellationPolicy: true,
          luggagePolicy: true,
          boardingInstructions: true,
          isActive: true,
          amenities: true,
          ownerPhone: true,
          operatorInformation: { select: { supportPhone: true } },
          routePoints: { orderBy: [{ type: "asc" }, { order: "asc" }], select: { id: true, type: true, name: true, city: true, address: true, distanceFromStartKm: true, distanceKm: true, fare: true, time: true } },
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
      seats: {
        select: {
          id: true,
          seatNumber: true,
          status: true,
          lockedUntil: true,
        },
      },
      vehicle: {
        select: {
          id: true,
          name: true,
          totalDecks: true,
          isActive: true,
          seatTemplates: {
            select: {
              id: true,
              vehicleId: true,
              seatNumber: true,
              deck: true,
              type: true,
              rowSpan: true,
              colSpan: true,
              xPosition: true,
              yPosition: true,
            },
          },
        },
      },
    },
  }));

  if (!trip) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }

  const templateBySeatNumber = new Map(
    trip.vehicle?.seatTemplates.map((template) => [template.seatNumber, template]) ?? [],
  );
  const { imageMetadata, ...busFields } = trip.bus;
  const response = {
    ...trip,
    travelDate: trip.travelDate.toISOString(),
    departureTime: trip.departureTime.toISOString(),
    arrivalTime: trip.arrivalTime.toISOString(),
    fare: Number(trip.fare),
    baseFare: 799,
    bus: { ...busFields, imageGallery: normalizeBusImageGallery(trip.bus.images, imageMetadata), supportPhone: trip.bus.operatorInformation?.supportPhone ?? null, routePoints: trip.bus.routePoints.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), distanceKm: point.distanceKm === null ? null : Number(point.distanceKm), fare: Number(point.fare) })) },
    seats: trip.seats.map((seat) => {
      const template = templateBySeatNumber.get(seat.seatNumber);
      return {
        ...seat,
        seatTemplateId: template?.id ?? seat.id,
        type: template?.type,
        deck: template?.deck,
        rowSpan: template?.rowSpan,
        colSpan: template?.colSpan,
        xPosition: template?.xPosition,
        yPosition: template?.yPosition,
      };
    }),
  };
  perf.finish();
  return NextResponse.json(response);
}

/**
 * DELETE /api/trips/[id]
 *
 * Permanently deletes a scheduled trip. Admin only.
 * Trips with any booking history are protected so ticket and payment history
 * cannot be removed accidentally.
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });

  const trip = await prisma.trip.findFirst({
    where: { id: params.id, ...ownedTripWhere(guard.user) },
    include: {
      _count: { select: { bookings: true } },
    },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  if (trip._count.bookings > 0) {
    return NextResponse.json({ error: "This trip has booking history and cannot be permanently deleted. Cancel or move its bookings first." }, { status: 409 });
  }

  await prisma.$transaction(async (tx) => {
    await tx.seatReservation.deleteMany({ where: { scheduleId: params.id } });
    await tx.seat.deleteMany({ where: { tripId: params.id } });
    await tx.trip.delete({ where: { id: params.id } });
  });
  return NextResponse.json({ success: true });
}
