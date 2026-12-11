import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireConductor } from "@/lib/requireConductor";
import { verifyTicketQr } from "@/lib/ticket";
import { conductorBusinessDate } from "@/lib/conductorDate";

const scanSchema = z.object({ token: z.string().trim().min(1).max(4096) });

function isToday(date: Date) {
  return conductorBusinessDate(date) === conductorBusinessDate();
}

export async function POST(req: NextRequest) {
  const guard = await requireConductor(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = scanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const token = parsed.data.token;
  try {
  const isQr = token.split(".").length === 3;
  let payload: Awaited<ReturnType<typeof verifyTicketQr>> | null = null;
  if (isQr) {
    if (!process.env.TICKET_QR_SECRET && !process.env.JWT_SECRET) {
      return NextResponse.json({ error: "Ticket QR verification is not configured." }, { status: 503 });
    }
    try {
      payload = await verifyTicketQr(token);
    } catch {
      return NextResponse.json({ valid: false, reason: "Invalid or expired ticket QR." });
    }
  }

  const booking = await prisma.booking.findFirst({
    where: payload ? { id: payload.bookingId } : { OR: [{ id: token }, { bookingCode: token }, { ticketCode: token }] },
    include: {
      user: { select: { name: true, phone: true } },
      payment: { select: { status: true } },
      trip: { include: { bus: true, route: true } },
      seats: { select: { seatNumber: true } },
      priceBreakdown: { select: { seatNumber: true, seatType: true } },
    },
  });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const savedSeatNumbers = booking?.passengerInfo as { seatNumbers?: unknown } | undefined;
  const currentSeatNumbers = booking
    ? booking.seats.length
      ? booking.seats.map((seat) => seat.seatNumber)
      : Array.isArray(savedSeatNumbers?.seatNumbers)
        ? savedSeatNumbers.seatNumbers.filter((seat): seat is string => typeof seat === "string")
        : []
    : [];
  const reason = !booking ? "Ticket not found"
    : guard.user.role !== "ADMIN" && guard.user.assignedBusId && booking.trip.busId !== guard.user.assignedBusId ? "Ticket is for a different assigned bus"
    : guard.user.role !== "ADMIN" && guard.user.assignedTripId && booking.tripId !== guard.user.assignedTripId ? "Ticket is for a different assigned trip"
    : payload && (
      payload.tripId !== booking.tripId ||
      payload.ticketCode !== booking.bookingCode ||
      [...payload.seatNumbers].sort().join("|") !== currentSeatNumbers.sort().join("|")
    ) ? "QR ticket details do not match this booking"
    : booking && !isToday(booking.trip.travelDate) ? "Ticket is for a different date"
    : booking && ["CANCELLED", "REFUNDED", "EXPIRED"].includes(booking.status) ? `Ticket is ${booking.status.toLowerCase()}`
    : booking && (booking.paymentStatus !== "PAID" || booking.payment?.status !== "PAID") ? "Ticket is unpaid"
    : booking && !booking.bookingCode ? "Ticket code is unavailable"
    : booking && (booking.status === "BOARDED" || booking.boardedAt) ? "Ticket has already been boarded"
    : booking && booking.status !== "CONFIRMED" ? `Ticket is ${booking.status.toLowerCase()}`
    : null;

  if (booking) {
    await prisma.scanLog.create({
      data: {
        ticketCode: booking.bookingCode ?? booking.ticketCode ?? booking.id,
        bookingId: booking.id,
        result: reason ? "REJECTED" : "VALIDATED",
        reason,
        scannedBy: guard.user.id,
        ip,
      },
    });
  }

  if (reason || !booking) {
    return NextResponse.json({ valid: false, reason: reason ?? "Ticket not found" });
  }

  return NextResponse.json({
    valid: true,
    bookingId: booking.id,
    customerName: booking.user.name,
    phone: booking.user.phone,
    busNumber: booking.trip.bus.busNumber,
    route: { source: booking.trip.route.source, destination: booking.trip.route.destination },
    travelDate: booking.trip.travelDate,
    departureTime: booking.trip.departureTime,
    seats: currentSeatNumbers,
    seatTypes: currentSeatNumbers.map((seatNumber) => ({
      seatNumber,
      type: booking.priceBreakdown.find((line) => line.seatNumber === seatNumber)?.seatType ?? "SEAT",
    })),
    amountPaid: Number(booking.totalAmount),
    paymentStatus: booking.paymentStatus,
  }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Could not validate conductor ticket", error);
    return NextResponse.json({ error: "Could not validate ticket." }, { status: 500 });
  }
}
