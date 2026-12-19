import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBusWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
import { getCustomSession } from "@/lib/session";
export const dynamic = "force-dynamic";

/**
 * GET /api/buses/[id]
 *
 * Returns a specific bus by id.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view bus details." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });
  const bus = await prisma.bus.findUnique({
    where: { id: params.id },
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
      routeId: true,
      route: { select: { id: true, source: true, destination: true, pickupPoint: true, dropPoint: true } },
      isSoldOut: true,
      soldOutAt: true,
      createdAt: true,
      trips: {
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
      },
    },
  });

  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });

  return NextResponse.json(bus);
}

/**
 * DELETE /api/buses/[id]
 *
 * Deletes (deactivates) a bus from the admin listing. Admin only.
 * Blocked when the bus has active trips with CONFIRMED bookings â€” the operator
 * must cancel or move those bookings first.
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });

  const bus = await prisma.bus.findFirst({
    where: { id: params.id, ...ownedBusWhere(guard.user) },
    include: {
      _count: { select: { trips: true } },
      trips: {
        where: { isActive: true },
        include: {
          _count: { select: { bookings: { where: { status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } } } } } },
          bookings: { where: { status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } },
        },
      },
    },
  });

  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });

  // Check if any upcoming active trip for this bus has confirmed bookings
  const tripsWithConfirmedBookings = bus.trips.filter((t) => t._count.bookings > 0);
  if (tripsWithConfirmedBookings.length > 0) {
    return NextResponse.json(
      { error: "Cancel or move the bookings first" },
      { status: 409 }
    );
  }

  await prisma.bus.update({ where: { id: params.id }, data: { isActive: false } });
  return NextResponse.json({ success: true });
}

