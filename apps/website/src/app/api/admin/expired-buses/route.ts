import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { toJsonRow } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const admin = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { role: true } });
  if (admin?.role !== "ADMIN") return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const now = new Date();
  const trips = await prisma.trip.findMany({
    where: { isActive: true, departureTime: { lt: now } },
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
