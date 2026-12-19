import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSeatLocks } from "@/lib/redis";
import { isValidRecordId } from "@/lib/recordId";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  if (!await getCustomSession()) return NextResponse.json({ error: "Log in to view seat availability." }, { status: 401 });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const trip = await prisma.trip.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      vehicle: { select: { seatTemplates: { select: { id: true, seatNumber: true } } } },
    },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found" }, { status: 404 });

  const templates = trip.vehicle?.seatTemplates ?? [];
  const locks = await getSeatLocks(trip.id, templates.map((template) => template.id));
  const reservations = await prisma.seatReservation.findMany({
    where: {
      scheduleId: trip.id,
      seatTemplateId: { in: templates.map((template) => template.id) },
      status: "LOCKED",
      lockedUntil: { gt: new Date() },
    },
    select: { seatTemplateId: true, lockedUntil: true },
  });
  const databaseLocks = new Map(reservations.map((reservation) => [
    reservation.seatTemplateId,
    reservation.lockedUntil?.toISOString(),
  ]));
  const lockedSeats = templates.flatMap((template) => {
    const lock = locks.get(template.id);
    const expiresAt = lock?.expiresAt ?? databaseLocks.get(template.id);
    return expiresAt ? [{ seatTemplateId: template.id, seatNo: template.seatNumber, expiresAt }] : [];
  });

  return NextResponse.json({ tripId: trip.id, lockedSeats });
}
