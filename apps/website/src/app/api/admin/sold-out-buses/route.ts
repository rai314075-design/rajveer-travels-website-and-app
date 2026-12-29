import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const buses = await prisma.bus.findMany({
    where: { isSoldOut: true, deletedAt: null, isActive: true },
    orderBy: { busNumber: "asc" },
    include: {
      trips: {
        where: { isActive: true, deletedAt: null, departureTime: { gt: new Date() } },
        orderBy: { departureTime: "asc" },
        include: {
          route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
          seats: { where: { status: "BOOKED" }, select: { id: true } },
          bookings: {
            where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } },
            select: { totalAmount: true },
          },
        },
      },
    },
  });

  const listings = buses.flatMap((bus) =>
    bus.trips.map((trip) => ({
      busId: bus.id,
      busNumber: bus.busNumber,
      operator: bus.operator,
      type: bus.type,
      totalSeats: bus.totalSeats,
      tripId: trip.id,
      route: trip.route,
      departureTime: trip.departureTime.toISOString(),
      seatsSold: trip.seats.length,
      totalRevenue: trip.bookings.reduce((sum, booking) => sum + Number(booking.totalAmount), 0),
      soldOutAt: bus.soldOutAt?.toISOString() ?? null,
    })),
  );

  return NextResponse.json({ listings });
}
