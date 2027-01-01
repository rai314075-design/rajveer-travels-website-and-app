import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { TripClient } from "./TripClient";
import { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isValidRecordId } from "@/lib/recordId";
import { calculateLowestSeatFare, DEFAULT_BASE_FARE } from "@/lib/calculateFare";
import { formatDate as formatDateIndia, formatDateInput, formatTime as formatTimeIndia } from "@/lib/formatDate";
import { createPerfTiming } from "@/lib/perfTiming";

interface TripData {
  id: string;
  bus: {
    operator: string;
    busNumber: string;
    description: string | null;
    ownerPhone: string | null;
    supportPhone: string | null;
    registrationNumber: string | null;
    type: string;
    amenities: string[];
    hasWifi: boolean;
    hasChargingPoints: boolean;
    images: string[];
    cancellationPolicy: string | null;
    luggagePolicy: string | null;
    boardingInstructions: string | null;
    routePoints: Array<{ id: string; type: string; name: string; city: string; address: string | null; distanceFromStartKm: number; distanceKm: number | null; fare: number; order: number; time: string | null }>;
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
  durationMinutes: number;
  dateParam: string;
  requestedSeats: string;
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

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  if (!await getCustomSession()) return { title: "Log in to view trip | Rajveer Travels" };
  if (!isValidRecordId(params.id)) return { title: "Trip Not Found | Rajveer Travels" };
  const perf = createPerfTiming("/trip/[id]:metadata");
  const trip = await perf.db("trip.findUnique metadata", () => prisma.trip.findUnique({
    where: { id: params.id },
    select: {
      bus: { select: { operator: true, busNumber: true } },
      route: { select: { source: true, destination: true } },
    },
  }));
  perf.finish();
  if (!trip) return { title: "Trip Not Found" };
  return {
    title: `${trip.bus.operator} — ${trip.bus.busNumber} | ${trip.route.source} → ${trip.route.destination}`,
  };
}

export default async function TripPage({ params, searchParams }: { params: { id: string }; searchParams: { source?: string; destination?: string; from?: string; to?: string; date?: string; seats?: string } }) {
  const tripId = params.id;
  if (!isValidRecordId(tripId)) notFound();
  const sessionUser = await getCustomSession();
  if (!sessionUser) {
    const query = new URLSearchParams(Object.entries(searchParams).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    const returnTo = `/trip/${encodeURIComponent(tripId)}${query.size ? `?${query.toString()}` : ""}`;
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(returnTo)}`);
  }
  const searchedFrom = searchParams.from ?? searchParams.source;
  const searchedTo = searchParams.to ?? searchParams.destination;

  // Fetch trip data
  const perf = createPerfTiming("/trip/[id]");
  const trip = await perf.db("trip.findUnique", () => prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      travelDate: true,
      departureTime: true,
      arrivalTime: true,
      fare: true,
      bus: { select: {
        operator: true,
        busNumber: true,
        description: true,
        ownerPhone: true,
        registrationNumber: true,
        type: true,
        amenities: true,
        hasWifi: true,
        hasChargingPoints: true,
        images: true,
        cancellationPolicy: true,
        luggagePolicy: true,
        boardingInstructions: true,
        operatorInformation: { select: { supportPhone: true } },
        routePoints: {
          orderBy: [{ type: "asc" }, { order: "asc" }],
          select: { id: true, type: true, name: true, city: true, address: true, distanceFromStartKm: true, distanceKm: true, fare: true, order: true, time: true },
        },
      } },
      route: { select: {
        source: true,
        destination: true,
        stops: true,
        pickupPoint: true,
        dropPoint: true,
        pickupAddress: true,
        pickupMapsUrl: true,
        dropAddress: true,
        dropMapsUrl: true,
      } },
      vehicle: { select: { seatTemplates: { select: { id: true, seatNumber: true, type: true } } } },
      seats: {
        select: {
          id: true,
          seatNumber: true,
          status: true,
        },
      },
    },
  }));

  if (!trip) notFound();

  const userId = sessionUser.id;

  const routePoints = trip.bus.routePoints;
  const pickups = routePoints.filter((point) => point.type === "PICKUP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const drops = routePoints.filter((point) => point.type === "DROP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const sourceAnchor = routePoints.find((point) => point.type === "PICKUP" && searchedFrom && (point.city.toLowerCase() === searchedFrom.toLowerCase() || point.name.toLowerCase() === searchedFrom.toLowerCase())) ?? pickups[0];
  const destinationAnchor = routePoints.find((point) => point.type === "DROP" && searchedTo && (point.city.toLowerCase() === searchedTo.toLowerCase() || point.name.toLowerCase() === searchedTo.toLowerCase())) ?? drops[drops.length - 1];
  let segmentFare = Number(trip.fare ?? DEFAULT_BASE_FARE);
  if (sourceAnchor && destinationAnchor) {
    try { segmentFare = calculateLowestSeatFare(trip, sourceAnchor.id, destinationAnchor.id); } catch { /* keep the stored trip fare if the points are not ordered */ }
  }
  const tripData: TripData = {
    id: trip.id,
    bus: {
      operator: trip.bus.operator,
      busNumber: trip.bus.busNumber,
      description: trip.bus.description,
      ownerPhone: trip.bus.ownerPhone,
      supportPhone: trip.bus.operatorInformation?.supportPhone ?? null,
      registrationNumber: trip.bus.registrationNumber,
      type: trip.bus.type,
      amenities: trip.bus.amenities,
      hasWifi: trip.bus.hasWifi,
      hasChargingPoints: trip.bus.hasChargingPoints,
      images: trip.bus.images.filter((image) => /^https?:\/\//i.test(image)),
      cancellationPolicy: trip.bus.cancellationPolicy,
      luggagePolicy: trip.bus.luggagePolicy,
      boardingInstructions: trip.bus.boardingInstructions,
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
    travelDate: formatDateIndia(trip.travelDate),
    departureTime: formatTimeIndia(trip.departureTime),
    arrivalTime: formatTimeIndia(trip.arrivalTime),
    fare: segmentFare,
    baseFare: segmentFare,
    durationMinutes: Math.max(0, Math.round((trip.arrivalTime.getTime() - trip.departureTime.getTime()) / 60_000)),
    dateParam: searchParams.date ?? formatDateInput(trip.travelDate),
    requestedSeats: searchParams.seats ?? "",
    searchedFromKm: sourceAnchor ? Number(sourceAnchor.distanceFromStartKm) : 0,
    searchedToKm: destinationAnchor ? Number(destinationAnchor.distanceFromStartKm) : Math.max(1, ...routePoints.map((point) => Number(point.distanceFromStartKm))),
    searchedFromCity: searchedFrom || trip.route.source,
    searchedToCity: searchedTo || trip.route.destination,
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

  perf.finish();
  return <TripClient trip={tripData} userId={userId} phoneVerified={Boolean(sessionUser.phoneVerified)} tripId={tripId} />;
}
