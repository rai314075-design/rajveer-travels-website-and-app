import { formatDate, formatDateTime, formatTime } from "@/lib/formatDate";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export default async function TripSeatOccupancyPage({ params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user || !["ADMIN", "SUPER_ADMIN"].includes(user.role ?? "")) notFound();
  const trip = await prisma.trip.findFirst({
    where: { id: params.id, ...(user.role === "SUPER_ADMIN" ? {} : { bus: { ownerId: user.id } }) },
    include: {
      bus: { include: { routePoints: { orderBy: { order: "asc" } } } }, route: true,
      vehicle: { include: { seatTemplates: { orderBy: [{ deck: "asc" }, { yPosition: "asc" }, { xPosition: "asc" }] } } },
      bookingSeats: { where: { booking: { status: { in: ["CONFIRMED", "CANCELLATION_REQUESTED", "REFUND_PROCESSING", "BOARDED"] } } }, include: { booking: { select: { bookingCode: true, status: true, pickupSnapshot: true, dropSnapshot: true } } }, orderBy: { fromKm: "asc" } },
    },
  });
  if (!trip) notFound();
  const points = trip.bus.routePoints;
  const start = points.length ? Math.min(...points.map(p => Number(p.distanceFromStartKm))) : 0;
  const end = points.length ? Math.max(...points.map(p => Number(p.distanceFromStartKm))) : Math.max(1, Number(trip.route.distanceKm));
  const span = Math.max(1, end - start);
  const seats = trip.vehicle?.seatTemplates ?? [];
  return <main className="mx-auto max-w-6xl space-y-5"><Link href="/admin/trips" className="text-sm font-semibold text-brand-700">← Trips</Link><header><h1 className="text-2xl font-bold">Seat occupancy · {trip.bus.busNumber}</h1><p className="text-sm text-gray-600">{trip.route.source} → {trip.route.destination} · {formatDateTime(trip.departureTime)}</p></header><div className="flex justify-between text-xs text-gray-500"><span>{trip.route.source} · {start} km</span><span>{trip.route.destination} · {end} km</span></div><div className="space-y-2">{seats.map(seat => { const intervals = trip.bookingSeats.filter(row => row.seatNumber === seat.seatNumber); return <div key={seat.id} className="grid grid-cols-[64px_1fr] items-center gap-3"><span className="text-sm font-semibold">Seat {seat.seatNumber}</span><div className="relative h-8 rounded bg-gray-100">{intervals.map((row, i) => { const from = row.fromKm === null ? start : Number(row.fromKm); const to = row.toKm === null ? end : Number(row.toKm); const left = Math.max(0, (from - start) / span * 100); const width = Math.max(1, Math.min(100 - left, (to - from) / span * 100)); return <div key={`${row.id}-${i}`} title={`${row.booking.bookingCode ?? "Legacy booking"}: ${from}–${to} km (${row.booking.status})`} className="absolute inset-y-0 overflow-hidden rounded bg-brand-600 px-1 text-[10px] font-semibold leading-8 text-white" style={{ left: `${left}%`, width: `${width}%` }}>{row.booking.bookingCode ?? "Booked"} · {from}–{to} km</div>; })}{intervals.length === 0 && <span className="px-2 text-xs leading-8 text-green-700">Free across route</span>}</div></div>; })}</div>{seats.length === 0 && <p className="text-sm text-gray-500">No seat layout is assigned to this trip.</p>}<div className="flex flex-wrap gap-3 text-xs text-gray-600">{points.map(p => <span key={p.id}>{p.name}: {Number(p.distanceFromStartKm)} km</span>)}</div></main>;
}
