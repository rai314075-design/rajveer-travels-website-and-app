import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Log in to view sold-out buses" }, { status: 401 });

  const admin = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { role: true },
  });
  if (admin?.role !== "ADMIN") return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const buses = await prisma.bus.findMany({
    where: { isSoldOut: true },
    orderBy: { busNumber: "asc" },
    include: {
      trips: {
        where: { isActive: true, departureTime: { gt: new Date() } },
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
