import { Prisma } from "@prisma/client";

export const DEFAULT_BASE_FARE = 799;

type FarePoint = {
  id: string;
  type: string;
  name: string;
  city: string;
  address: string | null;
  time: string | null;
  order: number;
  distanceFromStartKm: Prisma.Decimal | number;
  fare?: Prisma.Decimal | number | null;
};

type FareTrip = {
  fare: Prisma.Decimal | number;
  baseFare?: Prisma.Decimal | number | null;
  bus: { routePoints: FarePoint[] };
};

function pointFare(point: FarePoint) {
  return Number(point.fare ?? (point.order === 0 ? 1 : DEFAULT_BASE_FARE * point.order));
}

export function calculateFare(trip: FareTrip, pickupId: string, dropId: string, seatCount: number, seatTypes: string[] = []) {
  if (!Number.isSafeInteger(seatCount) || seatCount < 1) throw new Error("Seat count must be a positive integer");
  if (seatTypes.length && seatTypes.length !== seatCount) throw new Error("Seat types must match the selected seats");
  const pickup = trip.bus.routePoints.find((point) => point.id === pickupId && point.type === "PICKUP");
  const drop = trip.bus.routePoints.find((point) => point.id === dropId && point.type === "DROP");
  if (!pickup || !drop) throw new Error("Pickup or drop point not found");
  const distanceKm = Number(drop.distanceFromStartKm) - Number(pickup.distanceFromStartKm);
  if (!(distanceKm > 0)) throw new Error("Drop point must be after pickup point");

  const configuredFloor = Number(trip.baseFare ?? DEFAULT_BASE_FARE);
  const minimumFare = Math.max(DEFAULT_BASE_FARE, Number.isFinite(configuredFloor) ? configuredFloor : DEFAULT_BASE_FARE);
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

export async function calculateMinPrice(trip: FareTrip) {
  return Math.max(DEFAULT_BASE_FARE, Number(trip.baseFare ?? DEFAULT_BASE_FARE));
}
