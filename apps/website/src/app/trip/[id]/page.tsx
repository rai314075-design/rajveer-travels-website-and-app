import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { TripClient } from "./TripClient";
import { Metadata } from "next";

interface TripData {
  id: string;
  bus: {
    operator: string;
    busNumber: string;
    description: string | null;
    ownerPhone: string | null;
    type: string;
    amenities: string[];
    hasWifi: boolean;
    hasChargingPoints: boolean;
    routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; time: string | null }>;
  };
  route: {
    source: string;
    destination: string;
    pickupPoint: string | null;
    dropPoint: string | null;
    pickupAddress: string | null;
    pickupMapsUrl: string | null;
    dropAddress: string | null;
    dropMapsUrl: string | null;
  };
  travelDate: string; // DD/MM/YYYY
  departureTime: string; // HH:mm
  arrivalTime: string; // HH:mm
  fare: number;
  baseFare: number;
  seats: Array<{
    id: string;
    seatNumber: string;
    status: string;
    seatTemplateId: string;
    type?: "SEAT" | "SLEEPER";
  }>;
  searchedFromKm: number;
  searchedToKm: number;
  searchedFromCity: string;
  searchedToCity: string;
}

/**
 * Format date as DD/MM/YYYY
 */
function formatDate(date: Date): string {
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

/**
 * Format time as HH:mm (24-hour)
 */
function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const trip = await prisma.trip.findUnique({
    where: { id: params.id },
    include: { bus: true, route: true },
  });
  if (!trip) return { title: "Trip Not Found" };
  return {
    title: `${trip.bus.operator} — ${trip.bus.busNumber} | ${trip.route.source} → ${trip.route.destination}`,
  };
}

export default async function TripPage({ params, searchParams }: { params: { id: string }; searchParams: { source?: string; destination?: string } }) {
  const tripId = params.id;

  // Fetch trip data
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      bus: { include: { routePoints: { orderBy: [{ type: "asc" }, { order: "asc" }] } } },
      route: true,
      vehicle: { include: { seatTemplates: true } },
      seats: {
        select: {
          id: true,
          seatNumber: true,
          status: true,
          lockedUntil: true,
        },
      },
    },
  });

  if (!trip) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-bold">Trip not found</h1>
        <p>The requested trip does not exist or has no bus assigned.</p>
        <a href="/" className="text-brand-600 hover:text-purple-600">
          ← Back to home
        </a>
      </div>
    );
  }

  // Check auth server-side
  const sessionUser = await getCustomSession();
  const userId = sessionUser?.id ?? null;

  const routePoints = trip.bus.routePoints;
  const sourceAnchor = routePoints.find((point) => searchParams.source && point.city.toLowerCase() === searchParams.source.toLowerCase());
  const destinationAnchor = routePoints.find((point) => searchParams.destination && point.city.toLowerCase() === searchParams.destination.toLowerCase());
  const tripData: TripData = {
    id: trip.id,
    bus: {
      operator: trip.bus.operator,
      busNumber: trip.bus.busNumber,
      description: trip.bus.description,
      ownerPhone: trip.bus.ownerPhone,
      type: trip.bus.type,
      amenities: trip.bus.amenities,
      hasWifi: trip.bus.hasWifi,
      hasChargingPoints: trip.bus.hasChargingPoints,
      routePoints: routePoints.map((point) => ({ ...point, distanceFromStartKm: Number(point.distanceFromStartKm), distanceKm: point.distanceKm === null ? null : Number(point.distanceKm), fare: Number(point.fare) })),
    },
    route: {
      source: trip.route.source,
      destination: trip.route.destination,
      pickupPoint: trip.route.pickupPoint,
      dropPoint: trip.route.dropPoint,
      pickupAddress: trip.route.pickupAddress,
      pickupMapsUrl: trip.route.pickupMapsUrl,
      dropAddress: trip.route.dropAddress,
      dropMapsUrl: trip.route.dropMapsUrl,
    },
    travelDate: formatDate(trip.travelDate),
    departureTime: formatTime(trip.departureTime),
    arrivalTime: formatTime(trip.arrivalTime),
    fare: Number(trip.fare),
    baseFare: Math.max(799, Number(trip.baseFare ?? trip.minPrice ?? trip.fare)),
    searchedFromKm: sourceAnchor ? Number(sourceAnchor.distanceFromStartKm) : 0,
    searchedToKm: destinationAnchor ? Number(destinationAnchor.distanceFromStartKm) : Math.max(1, ...routePoints.map((point) => Number(point.distanceFromStartKm))),
    searchedFromCity: searchParams.source || trip.route.source,
    searchedToCity: searchParams.destination || trip.route.destination,
    seats: trip.vehicle?.seatTemplates.length
      ? trip.vehicle.seatTemplates.map((template) => ({
          id: template.id,
          seatNumber: template.seatNumber,
          status: trip.seats.find((seat) => seat.seatNumber === template.seatNumber)?.status || "AVAILABLE",
          seatTemplateId: template.id,
          type: template.type,
        }))
      : trip.seats.map((s) => ({
          id: s.id,
          seatNumber: s.seatNumber,
          status: s.status,
          seatTemplateId: s.id,
          type: "SEAT",
        })),
  };

  return <TripClient trip={tripData} userId={userId} tripId={tripId} />;
}
