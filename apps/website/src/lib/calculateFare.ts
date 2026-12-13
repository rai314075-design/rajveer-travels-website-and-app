import { Prisma } from "@prisma/client";

type FarePoint = { id: string; type: string; name: string; city: string; address: string | null; time: string | null; distanceFromStartKm: Prisma.Decimal | number };
type FareTrip = {
  fare: Prisma.Decimal | number;
  minPrice?: Prisma.Decimal | number | null;
  pricePerKm?: Prisma.Decimal | number | null;
  minimumFare?: Prisma.Decimal | number | null;
  roundingRule?: string | null;
  feeConfig?: Prisma.JsonValue | null;
  bus: { pricePerKm: Prisma.Decimal | number | null; minimumFare: Prisma.Decimal | number | null; seaterAddOn?: Prisma.Decimal | number; sleeperAddOn?: Prisma.Decimal | number; roundingRule: string; feeConfig: Prisma.JsonValue | null; routePoints: FarePoint[]; specialFares: { pickupPointId: string; dropPointId: string; price: Prisma.Decimal | number }[] };
};

export function calculateFare(trip: FareTrip, pickupId: string, dropId: string, seatCount: number, seatTypes: string[] = []) {
  if (!Number.isSafeInteger(seatCount) || seatCount < 1) throw new Error("Seat count must be a positive integer");
  if (seatTypes.length && seatTypes.length !== seatCount) throw new Error("Seat types must match the selected seats");
  const pickup = trip.bus.routePoints.find((p) => p.id === pickupId && p.type === "PICKUP");
  const drop = trip.bus.routePoints.find((p) => p.id === dropId && p.type === "DROP");
  if (!pickup || !drop) throw new Error("Pickup or drop point not found");
  const distanceKm = Number(drop.distanceFromStartKm) - Number(pickup.distanceFromStartKm);
  if (!(distanceKm > 0)) throw new Error("Drop point must be after pickup point");
  const pricePerKm = Number(trip.pricePerKm ?? trip.bus.pricePerKm ?? 0);
  const baseFarePerSeat = distanceKm * pricePerKm;
  const priceLines = Array.from({ length: seatCount }, (_, index) => {
    const seatType = seatTypes[index] ?? "SEAT";
    const addOn = seatType === "SLEEPER" ? Number(trip.bus.sleeperAddOn ?? 0) : Number(trip.bus.seaterAddOn ?? 0);
    return { seatType, baseFare: Math.round(baseFarePerSeat * 100) / 100, addOn: Math.round(addOn * 100) / 100, total: Math.round((baseFarePerSeat + addOn) * 100) / 100 };
  });
  const baseAmount = priceLines.reduce((sum, line) => sum + line.baseFare, 0);
  const addOnAmount = priceLines.reduce((sum, line) => sum + line.addOn, 0);
  const feeAmount = 0;
  return { pickup, drop, distanceKm, farePerSeat: priceLines[0]?.total ?? 0, seatCount, priceLines, baseAmount, addOnAmount, feeAmount, totalAmount: Math.round((baseAmount + addOnAmount + feeAmount) * 100) / 100 };
}

export async function calculateMinPrice(trip: FareTrip) {
  const pickups = trip.bus.routePoints.filter((p) => p.type === "PICKUP");
  const drops = trip.bus.routePoints.filter((p) => p.type === "DROP");
  const fares = pickups.flatMap((pickup) => drops.filter((drop) => Number(drop.distanceFromStartKm) > Number(pickup.distanceFromStartKm)).map((drop) => {
    try { return calculateFare(trip, pickup.id, drop.id, 1).farePerSeat; } catch { return Infinity; }
  }));
  return fares.length ? Math.min(...fares) : Number(trip.minimumFare ?? trip.bus.minimumFare ?? trip.fare);
}
