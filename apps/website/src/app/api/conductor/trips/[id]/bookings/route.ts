import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireConductor } from "@/lib/requireConductor";
import { conductorBusinessDate } from "@/lib/conductorDate";
import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const requestedDate = new URL(req.url).searchParams.get("date") ?? conductorBusinessDate();
  const validatedDate = dateSchema.safeParse(requestedDate);
  if (!validatedDate.success) {
    return NextResponse.json({ error: "date must be a valid YYYY-MM-DD date." }, { status: 400 });
  }
  const start = new Date(`${validatedDate.data}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const trip = await prisma.trip.findFirst({
    where: {
      id: params.id,
      isActive: true,
      travelDate: { gte: start, lt: end },
      ...(guard.user.role !== "ADMIN" && guard.user.assignedBusId ? { busId: guard.user.assignedBusId } : {}),
      ...(guard.user.role !== "ADMIN" && guard.user.assignedTripId ? { id: guard.user.assignedTripId } : {}),
    },
    select: {
      id: true,
      departureTime: true,
      bus: { select: { busNumber: true } },
      route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
      bookings: {
        where: { status: { in: ["CONFIRMED", "BOARDED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } }, bookingCode: { not: null } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          bookingCode: true,
          status: true,
          boardedAt: true,
          totalAmount: true,
          passengerInfo: true,
          user: { select: { name: true, phone: true } },
          seats: { select: { seatNumber: true } },
          priceBreakdown: { select: { seatNumber: true, seatType: true, baseFare: true, addOn: true, total: true } },
        },
      },
    },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found or not assigned to this conductor." }, { status: 404 });

  return NextResponse.json({
    trip: {
      id: trip.id,
      departureTime: trip.departureTime,
      bus: trip.bus,
      route: trip.route,
    },
    bookings: trip.bookings.map((booking) => {
      const saved = booking.passengerInfo as { seatNumbers?: unknown } | null;
      const seatNumbers = booking.seats.length
        ? booking.seats.map((seat) => seat.seatNumber)
        : Array.isArray(saved?.seatNumbers) ? saved.seatNumbers.filter((seat): seat is string => typeof seat === "string") : [];
      return {
        bookingId: booking.id,
        ticketCode: booking.bookingCode,
        passengerName: booking.user.name,
        phone: booking.user.phone,
        seats: seatNumbers.map((seatNumber) => {
          const price = booking.priceBreakdown.find((item) => item.seatNumber === seatNumber);
          return {
            seatNumber,
            ...(price ? { seatType: price.seatType, amount: Number(price.total) } : {}),
          };
        }),
        amountPaid: Number(booking.totalAmount),
        status: booking.status,
        boardedAt: booking.boardedAt,
        boardingStatus: booking.boardedAt ? "Boarded" : "Not boarded",
      };
    }),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
