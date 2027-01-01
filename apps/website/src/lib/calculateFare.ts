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
  route?: { stops?: unknown } | null;
  vehicle?: { seatTemplates?: Array<{ type: string }> } | null;
};

type FareRouteStop = { order: number; fare?: number; seatFare?: number; sleeperFare?: number };

function getRouteStops(trip: FareTrip): FareRouteStop[] {
  return Array.isArray(trip.route?.stops) ? trip.route.stops as FareRouteStop[] : [];
}

function hasSeatTypePricing(stops: FareRouteStop[]) {
  return stops.some((stop) => stop && (stop.seatFare !== undefined || stop.sleeperFare !== undefined));
}

function validateSeatTypePrices(stops: FareRouteStop[]) {
  if (stops.length < 2) throw new Error("Seat and sleeper prices are not configured for this route");
  for (let index = 0; index < stops.length; index += 1) {
    const stop = stops[index];
    if (!stop || !Number.isInteger(stop.order) || !Number.isFinite(stop.seatFare) || !Number.isFinite(stop.sleeperFare)) {
      throw new Error("Both seat and sleeper prices must be configured for every route stop");
    }
    if (index === 0 && (stop.seatFare !== 0 || stop.sleeperFare !== 0)) {
      throw new Error("Origin seat and sleeper prices must both be 0");
    }
    if (index > 0) {
      const previous = stops[index - 1];
      if (stop.order <= previous.order || stop.seatFare! <= previous.seatFare! || stop.sleeperFare! <= previous.sleeperFare!) {
        throw new Error("Route prices must increase between stops");
      }
    }
  }
}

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

  const routeStops = getRouteStops(trip);
  const usesSeatTypePrices = hasSeatTypePricing(routeStops);
  let priceLines: Array<{ seatType: string; baseFare: number; addOn: number; total: number }>;
  if (usesSeatTypePrices) {
    validateSeatTypePrices(routeStops);
    const fromIndex = routeStops.findIndex((stop) => stop.order === pickup.order);
    const toIndex = routeStops.findIndex((stop) => stop.order === drop.order);
    if (fromIndex < 0 || toIndex <= fromIndex) throw new Error("Pickup or drop stop not found on route");
    priceLines = Array.from({ length: seatCount }, (_, index) => {
      const seatType = seatTypes[index] ?? "SEAT";
      if (seatType !== "SEAT" && seatType !== "SLEEPER") throw new Error("Invalid seat type");
      const fromPrice = seatType === "SLEEPER" ? routeStops[fromIndex].sleeperFare! : routeStops[fromIndex].seatFare!;
      const toPrice = seatType === "SLEEPER" ? routeStops[toIndex].sleeperFare! : routeStops[toIndex].seatFare!;
      const baseFare = Math.round((toPrice - fromPrice) * 100) / 100;
      return { seatType, baseFare, addOn: 0, total: baseFare };
    });
  } else {
    const minimumFare = DEFAULT_BASE_FARE;
    const rawFare = Number(pickup.distanceFromStartKm) === 0
      ? pointFare(drop)
      : pointFare(drop) - pointFare(pickup);
    const farePerSeat = Math.round(Math.max(minimumFare, rawFare) * 100) / 100;
    priceLines = Array.from({ length: seatCount }, (_, index) => ({
      seatType: seatTypes[index] ?? "SEAT",
      baseFare: farePerSeat,
      addOn: 0,
      total: farePerSeat,
    }));
  }
  const baseAmount = priceLines.reduce((sum, line) => sum + line.baseFare, 0);
  const farePerSeat = Math.round((baseAmount / seatCount) * 100) / 100;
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
  const routeStops = getRouteStops(trip);
  if (hasSeatTypePricing(routeStops)) validateSeatTypePrices(routeStops);
  const pickups = trip.bus.routePoints.filter((point) => point.type === "PICKUP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const drops = trip.bus.routePoints.filter((point) => point.type === "DROP").sort((a, b) => Number(a.distanceFromStartKm) - Number(b.distanceFromStartKm));
  const pickup = pickups[0];
  const drop = drops[drops.length - 1];
  if (pickup && drop) return calculateLowestSeatFare(trip, pickup.id, drop.id);
  return Math.max(DEFAULT_BASE_FARE, Number(trip.minPrice ?? trip.fare ?? trip.baseFare ?? DEFAULT_BASE_FARE));
}

export async function calculateMinPrice(trip: FareTrip & { fare?: Prisma.Decimal | number | null; minPrice?: Prisma.Decimal | number | null }) {
  return calculateFullRouteFare(trip);
}

export function tripSeatTypes(trip: FareTrip) {
  const types = [...new Set((trip.vehicle?.seatTemplates ?? []).map((seat) => seat.type))];
  return types.length ? types : ["SEAT"];
}

export function calculateLowestSeatFare(trip: FareTrip, pickupId: string, dropId: string, seatTypes = tripSeatTypes(trip)) {
  const fares = seatTypes.map((seatType) => calculateFare(trip, pickupId, dropId, 1, [seatType]).priceLines[0].baseFare);
  if (!fares.length) throw new Error("No seat types are available for this bus");
  return Math.min(...fares);
}
