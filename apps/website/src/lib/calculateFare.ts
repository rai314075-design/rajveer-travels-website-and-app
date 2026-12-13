import { Prisma } from "@prisma/client";

type FarePoint = { id: string; type: string; name: string; city: string; address: string | null; time: string | null; distanceFromStartKm: Prisma.Decimal | number };
type FareTrip = {
  fare: Prisma.Decimal | number;
  minPrice?: Prisma.Decimal | number | null;
  pricePerKm?: Prisma.Decimal | number | null;
  minimumFare?: Prisma.Decimal | number | null;
  roundingRule?: string | null;
  feeConfig?: Prisma.JsonValue | null;
  bus: { pricePerKm: Prisma.Decimal | number | null; minimumFare: Prisma.Decimal | number | null; roundingRule: string; feeConfig: Prisma.JsonValue | null; routePoints: FarePoint[]; specialFares: { pickupPointId: string; dropPointId: string; price: Prisma.Decimal | number }[] };
};

export function calculateFare(trip: FareTrip, pickupId: string, dropId: string, seatCount: number) {
  if (!Number.isSafeInteger(seatCount) || seatCount < 1) throw new Error("Seat count must be a positive integer");
  const pickup = trip.bus.routePoints.find((p) => p.id === pickupId && p.type === "PICKUP");
  const drop = trip.bus.routePoints.find((p) => p.id === dropId && p.type === "DROP");
  if (!pickup || !drop) throw new Error("Pickup or drop point not found");
  const distanceKm = Number(drop.distanceFromStartKm) - Number(pickup.distanceFromStartKm);
  if (!(distanceKm > 0)) throw new Error("Drop point must be after pickup point");
  const minimumFare = Number(trip.minimumFare ?? trip.bus.minimumFare ?? trip.fare);
  const pricePerKm = Number(trip.pricePerKm ?? trip.bus.pricePerKm ?? 0);
  const special = trip.bus.specialFares.find((item) => item.pickupPointId === pickupId && item.dropPointId === dropId);
  const rounding = Number(trip.roundingRule ?? trip.bus.roundingRule) || 1;
  const farePerSeat = special ? Number(special.price) : Math.max(minimumFare, Math.round((distanceKm * pricePerKm) / rounding) * rounding);
  const baseAmount = farePerSeat * seatCount;
  const feeConfig = trip.feeConfig ?? trip.bus.feeConfig;
  const fee = feeConfig && typeof feeConfig === "object" ? feeConfig as Record<string, unknown> : {};
  const feeAmount = Number(fee.fixed ?? 0) * seatCount + baseAmount * Number(fee.percentage ?? 0) / 100;
  return { pickup, drop, distanceKm, farePerSeat, seatCount, baseAmount, feeAmount, totalAmount: Math.round((baseAmount + feeAmount) * 100) / 100 };
}

export async function calculateMinPrice(trip: FareTrip) {
  const pickups = trip.bus.routePoints.filter((p) => p.type === "PICKUP");
  const drops = trip.bus.routePoints.filter((p) => p.type === "DROP");
  const fares = pickups.flatMap((pickup) => drops.filter((drop) => Number(drop.distanceFromStartKm) > Number(pickup.distanceFromStartKm)).map((drop) => {
    try { return calculateFare(trip, pickup.id, drop.id, 1).farePerSeat; } catch { return Infinity; }
  }));
  return fares.length ? Math.min(...fares) : Number(trip.minimumFare ?? trip.bus.minimumFare ?? trip.fare);
}
