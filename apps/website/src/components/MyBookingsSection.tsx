import { prisma } from "@/lib/prisma";
import { expireBookingHold } from "@/lib/bookingPayment";
import { normalizeBusImageGallery } from "@rajveer/shared";
import BookingHistoryClient from "@/components/BookingHistoryClient";

export default async function MyBookingsSection({ userId }: { userId: string }) {
  const expiredBookings = await prisma.booking.findMany({
    where: { userId, status: "PENDING", paymentStatus: "UNPAID", holdExpiresAt: { lte: new Date() } },
    select: { id: true },
    take: 100,
  });
  await Promise.all(expiredBookings.map((booking) => expireBookingHold(booking.id)));
  const rows = await prisma.booking.findMany({
    where: { userId, hiddenByUserAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, totalAmount: true, status: true, paymentStatus: true, refundStatus: true, bookingCode: true,
      holdExpiresAt: true, createdAt: true, passengerInfo: true,
      trip: { select: {
        id: true, departureTime: true, arrivalTime: true,
        bus: { select: { operator: true, busNumber: true, ownerPhone: true, images: true, imageMetadata: true, routePoints: { select: { name: true, city: true, type: true, time: true } } } },
        route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
      } },
      payment: { select: { status: true } }, refundRequest: { select: { status: true } },
    },
  });
  const bookings = rows.map((booking) => ({
    ...booking,
    trip: {
      ...booking.trip,
      departureTime: booking.trip.departureTime.toISOString(),
      arrivalTime: booking.trip.arrivalTime.toISOString(),
      bus: {
        operator: booking.trip.bus.operator,
        busNumber: booking.trip.bus.busNumber,
        ownerPhone: booking.trip.bus.ownerPhone,
        imageGallery: normalizeBusImageGallery(booking.trip.bus.images, booking.trip.bus.imageMetadata),
        routePoints: booking.trip.bus.routePoints,
      },
    },
  }));
  return <BookingHistoryClient initialBookings={bookings as any} />;
}
