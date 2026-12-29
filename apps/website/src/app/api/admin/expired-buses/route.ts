import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedTripWhere } from "@/lib/ownership";
import { toJsonRow } from "@rajveer/shared";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const now = new Date();
  const trips = await prisma.trip.findMany({
    where: { isActive: true, deletedAt: null, arrivalTime: { lt: now }, AND: [{ bus: { deletedAt: null } }, ownedTripWhere(guard.user)] },
    orderBy: { departureTime: "desc" },
    include: {
      bus: { select: { id: true, busNumber: true, operator: true } },
      route: { select: { id: true, source: true, destination: true } },
      seats: { select: { status: true } },
      bookings: {
        where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } },
        select: { totalAmount: true },
      },
    },
  });

  return NextResponse.json({
    expiredAt: now.toISOString(),
    buses: toJsonRow(trips.map((trip) => ({
      tripId: trip.id,
      busId: trip.bus.id,
      busNumber: trip.bus.busNumber,
      operator: trip.bus.operator,
      route: trip.route,
      travelDate: trip.travelDate,
      departureTime: trip.departureTime,
      arrivalTime: trip.arrivalTime,
      totalSeats: trip.seats.length,
      seatsSold: trip.seats.filter((seat) => seat.status === "BOOKED").length,
      totalRevenue: trip.bookings.reduce((sum, booking) => sum + Number(booking.totalAmount), 0),
    }))),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
