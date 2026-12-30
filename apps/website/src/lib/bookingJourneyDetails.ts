import { prisma } from "@/lib/prisma";
import { normalizeBusImageGallery } from "@rajveer/shared";
import { bookingJourneyDetailsWhere, mapJourneyBookingStatus } from "@/lib/bookingJourneyStatus";

const activeBookingStatuses = new Set(["CONFIRMED", "BOARDED", "COMPLETED"]);
const inJourneyStatuses = new Set(["STARTED", "ON_TIME", "DELAYED", "ARRIVING"]);

export async function getBookingJourneyDetails(userId: string, bookingId?: string) {
  const bookings = await prisma.booking.findMany({
    where: bookingJourneyDetailsWhere(userId, bookingId),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      paymentStatus: true,
      passengerInfo: true,
      payment: { select: { status: true } },
      seats: { select: { seatNumber: true } },
      trip: {
        select: {
          id: true,
          departureTime: true,
          arrivalTime: true,
          bus: {
            select: {
              operator: true,
              busNumber: true,
              type: true,
              description: true,
              amenities: true,
              hasWifi: true,
              hasChargingPoints: true,
              images: true,
              imageMetadata: true,
              ownerPhone: true,
              operatorInformation: { select: { supportPhone: true, emergencyPhone: true } },
            },
          },
          route: {
            select: {
              source: true,
              destination: true,
              pickupPoint: true,
              dropPoint: true,
              pickupAddress: true,
              pickupMapsUrl: true,
              dropAddress: true,
              dropMapsUrl: true,
            },
          },
          journeyState: { select: { status: true } },
          journeyEvents: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 100,
            select: {
              id: true,
              previousStatus: true,
              status: true,
              source: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });

  return bookings.map((booking) => {
    const journeyStatus = booking.trip.journeyState?.status ?? "UPCOMING";
    const seatNumbers = booking.seats.length
      ? booking.seats.map((seat) => seat.seatNumber)
      : (() => {
          const value = booking.passengerInfo;
          if (!value || typeof value !== "object" || !("seatNumbers" in value)) return [];
          const savedSeats = (value as { seatNumbers?: unknown }).seatNumbers;
          return Array.isArray(savedSeats)
            ? savedSeats.filter((seat): seat is string => typeof seat === "string")
            : [];
        })();
    const contactsVisible =
      booking.paymentStatus === "PAID" && booking.payment?.status === "PAID" && activeBookingStatuses.has(booking.status);
    const passengerStatus =
      ["CANCELLED", "REFUNDED", "EXPIRED"].includes(booking.status)
        ? "CANCELLED"
        : booking.status === "COMPLETED"
          ? "COMPLETED"
          : booking.status === "BOARDED"
            ? inJourneyStatuses.has(journeyStatus) ? "IN_JOURNEY" : "BOARDED"
            : booking.status === "CONFIRMED" && booking.paymentStatus === "PAID" && booking.payment?.status === "PAID"
              ? "BOOKED"
              : "PENDING";

    return {
      bookingId: booking.id,
      bookingStatus: mapJourneyBookingStatus(booking.status),
      passengerStatus,
      paymentStatus: booking.payment?.status ?? null,
      seatNumbers,
      operator: {
        name: booking.trip.bus.operator,
        ownerPhone: contactsVisible ? booking.trip.bus.ownerPhone : null,
        supportPhone: contactsVisible ? booking.trip.bus.operatorInformation?.supportPhone ?? null : null,
        emergencyPhone: contactsVisible ? booking.trip.bus.operatorInformation?.emergencyPhone ?? null : null,
      },
      bus: {
        busNumber: booking.trip.bus.busNumber,
        type: booking.trip.bus.type,
        description: booking.trip.bus.description,
        amenities: booking.trip.bus.amenities,
        imageGallery: normalizeBusImageGallery(booking.trip.bus.images, booking.trip.bus.imageMetadata),
        hasWifi: booking.trip.bus.hasWifi,
        hasChargingPoints: booking.trip.bus.hasChargingPoints,
      },
      route: {
        source: booking.trip.route.source,
        destination: booking.trip.route.destination,
        pickupPoint: booking.trip.route.pickupPoint,
        dropPoint: booking.trip.route.dropPoint,
        pickupAddress: booking.trip.route.pickupAddress,
        pickupMapsUrl: booking.trip.route.pickupMapsUrl,
        dropAddress: booking.trip.route.dropAddress,
        dropMapsUrl: booking.trip.route.dropMapsUrl,
      },
      trip: {
        id: booking.trip.id,
        departureTime: booking.trip.departureTime.toISOString(),
        arrivalTime: booking.trip.arrivalTime.toISOString(),
        journeyStatus,
        statusHistory: [...booking.trip.journeyEvents]
          .reverse()
          .map((event) => ({
            id: event.id,
            previousStatus: event.previousStatus,
            status: event.status,
            source: event.source,
            createdAt: event.createdAt.toISOString(),
          })),
      },
    };
  });
}
