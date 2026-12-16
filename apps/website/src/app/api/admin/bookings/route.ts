import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { toJsonRow } from "@rajveer/shared";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const tripId = new URL(req.url).searchParams.get("tripId");
  try {
    const bookings = await prisma.booking.findMany({
      where: {
        status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] },
        paymentStatus: "PAID",
        payment: { is: { status: "PAID" } },
        bookingCode: { not: null },
        ...ownedBookingWhere(guard.user),
        ...(tripId ? { tripId } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        seats: { select: { id: true, seatNumber: true, status: true } },
        boardingRecords: { orderBy: { boardedAt: "asc" }, select: { seatNumber: true, boardedAt: true, boardedBy: true, manualReason: true } },
        scanLogs: { orderBy: { scannedAt: "desc" }, select: { result: true, reason: true, scannedBy: true, scannedAt: true, ip: true } },
        payment: { select: { status: true, amount: true, razorpayPaymentId: true } },
        refundRequest: { select: { status: true, amount: true, createdAt: true } },
        trip: {
          select: {
            id: true,
            travelDate: true,
            departureTime: true,
            arrivalTime: true,
            fare: true,
            bus: { select: { id: true, busNumber: true, operator: true } },
            route: { select: { id: true, source: true, destination: true, pickupPoint: true, dropPoint: true } },
          },
        },
      },
    });

    return NextResponse.json(
      toJsonRow(bookings.map((booking) => ({
        id: booking.id,
        status: booking.status,
        cancelledAt: booking.cancelledAt,
        cancelledByAdmin: booking.cancelledByAdmin,
        ticketCode: booking.bookingCode,
        boardedAt: booking.boardedAt,
        boardingRecords: booking.boardingRecords,
        scanLogs: booking.scanLogs,
        totalAmount: booking.totalAmount,
        createdAt: booking.createdAt,
        name: booking.user.name,
        email: booking.user.email,
        phone: booking.user.phone,
        user: booking.user,
        source: booking.trip.route.source,
        destination: booking.trip.route.destination,
        bus: booking.trip.bus,
        route: booking.trip.route,
        trip: booking.trip,
        seats: booking.seats,
        payment: booking.payment,
        refundRequest: booking.refundRequest,
      }))),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    logRedactedError("Unable to load admin bookings", error);
    return NextResponse.json({ error: "Unable to load bookings" }, { status: 500 });
  }
}
