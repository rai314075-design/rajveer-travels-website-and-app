import { Prisma } from "@prisma/client";

export const DEFAULT_BASE_FARE = 799;

type FarePoint = {
  id: string;
  type: string;
  name: string;
  city: string;
  address?: string | null;
  time: string | null;
  order: number;
  distanceFromStartKm: Prisma.Decimal | number;
  fare?: Prisma.Decimal | number | null;
};

type FareTrip = {
  baseFare?: Prisma.Decimal | number | null;
  bus: { routePoints: FarePoint[] };
};

function pointFare(point: FarePoint) {
  // The route origin is a marker, not a priced stop. Legacy rows may store ₹1 there.
  if (point.order === 0 || Number(point.distanceFromStartKm) === 0) return 0;
  return Number(point.fare ?? DEFAULT_BASE_FARE * point.order);
}

export function calculateFare(trip: FareTrip, pickupId: string, dropId: string, seatCount: number, seatTypes: string[] = []) {
  if (!Number.isSafeInteger(seatCount) || seatCount < 1) throw new Error("Seat count must be a positive integer");
  if (seatTypes.length && seatTypes.length !== seatCount) throw new Error("Seat types must match the selected seats");
  const pickup = trip.bus.routePoints.find((point) => point.id === pickupId && point.type === "PICKUP");
  const drop = trip.bus.routePoints.find((point) => point.id === dropId && point.type === "DROP");
  if (!pickup || !drop) throw new Error("Pickup or drop point not found");
  const distanceKm = Number(drop.distanceFromStartKm) - Number(pickup.distanceFromStartKm);
  if (!(distanceKm > 0)) throw new Error("Drop point must be after pickup point");

  const minimumFare = DEFAULT_BASE_FARE;
  const rawFare = Number(pickup.distanceFromStartKm) === 0
    ? pointFare(drop)
    : pointFare(drop) - pointFare(pickup);
  const farePerSeat = Math.round(Math.max(minimumFare, rawFare) * 100) / 100;
  const priceLines = Array.from({ length: seatCount }, (_, index) => ({
    seatType: seatTypes[index] ?? "SEAT",
    baseFare: farePerSeat,
    addOn: 0,
    total: farePerSeat,
  }));
  const baseAmount = farePerSeat * seatCount;
  return {
    pickup,
    drop,
    distanceKm,
    farePerSeat,
    seatCount,
    priceLines,
    baseAmount,
    addOnAmount: 0,
    feeAmount: 0,
    totalAmount: baseAmount,
  };
}

export function calculateFullRouteFare(trip: FareTrip & { fare?: Prisma.Decimal | number | null; minPrice?: Prisma.Decimal | number | null }) {
  const pickups = trip.bus.routePoints.filter((point) => point.type === "PICKUP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const drops = trip.bus.routePoints.filter((point) => point.type === "DROP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const pickup = pickups[0];
  const drop = drops[drops.length - 1];
  if (pickup && drop) {
    try { return calculateFare(trip, pickup.id, drop.id, 1).farePerSeat; } catch { /* use stored trip price if route points are incomplete */ }
  }
  return Math.max(DEFAULT_BASE_FARE, Number(trip.minPrice ?? trip.fare ?? trip.baseFare ?? DEFAULT_BASE_FARE));
}

export async function calculateMinPrice(trip: FareTrip & { fare?: Prisma.Decimal | number | null; minPrice?: Prisma.Decimal | number | null }) {
  return calculateFullRouteFare(trip);
}
