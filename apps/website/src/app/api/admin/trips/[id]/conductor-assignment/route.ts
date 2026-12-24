import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { logRedactedError } from "@rajveer/shared";
import { createUserNotification } from "@/lib/userNotifications";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";

const bodySchema = z.object({ conductorId: z.string().min(1), assigned: z.boolean() });

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const trip = await prisma.trip.findFirst({
    where: { id: params.id, ...(guard.user.role === "SUPER_ADMIN" ? {} : { bus: { ownerId: guard.user.id } }) },
    select: { conductors: { select: { conductor: { select: { id: true, name: true, email: true, phone: true } } } } },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  const conductors = await prisma.user.findMany({ where: { role: "CONDUCTOR", isActive: true }, select: { id: true, name: true, email: true, phone: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return NextResponse.json({ assigned: trip.conductors.map(({ conductor }) => conductor), conductors });
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!hasAllowedMutationOrigin(request)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A conductor and assignment state are required." }, { status: 400 });

  const trip = await prisma.trip.findFirst({
    where: { id: params.id, ...(guard.user.role === "SUPER_ADMIN" ? {} : { bus: { ownerId: guard.user.id } }) },
    select: { id: true, departureTime: true, travelDate: true, bus: { select: { id: true, busNumber: true } }, route: { select: { source: true, destination: true } } },
  });
  if (!trip) return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  const conductor = await prisma.user.findFirst({ where: { id: parsed.data.conductorId, role: "CONDUCTOR", isActive: true }, select: { id: true, name: true } });
  if (!conductor) return NextResponse.json({ error: "Active conductor not found." }, { status: 404 });

  let changed = false;
  await prisma.$transaction(async (tx) => {
    if (parsed.data.assigned) {
      const created = await tx.tripConductor.createMany({ data: [{ tripId: trip.id, conductorId: conductor.id, assignedById: guard.user.id }], skipDuplicates: true });
      changed = created.count > 0;
    } else {
      const removed = await tx.tripConductor.deleteMany({ where: { tripId: trip.id, conductorId: conductor.id } });
      changed = removed.count > 0;
    }
    if (changed) await tx.auditLog.create({
      data: {
        actorId: guard.user.id,
        action: parsed.data.assigned ? "TRIP_CONDUCTOR_ASSIGNED" : "TRIP_CONDUCTOR_UNASSIGNED",
        targetId: trip.id,
        before: { conductorId: conductor.id, conductorName: conductor.name, assigned: !parsed.data.assigned },
        after: { conductorId: conductor.id, conductorName: conductor.name, assigned: parsed.data.assigned, busNumber: trip.bus.busNumber },
      },
    });
  });

  if (changed) {
    const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }).format(trip.departureTime);
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(trip.departureTime);
    const message = parsed.data.assigned
      ? `New trip assigned: ${trip.route.source} -> ${trip.route.destination}, ${date}, ${time}, Bus ${trip.bus.busNumber}`
      : `Trip unassigned: ${trip.route.source} -> ${trip.route.destination}, ${date}, ${time}, Bus ${trip.bus.busNumber}`;
    void createUserNotification({ userId: conductor.id, type: "conductor_assigned", title: parsed.data.assigned ? "New trip assigned" : "Trip unassigned", message, link: `/conductor/my-trips/${encodeURIComponent(trip.id)}`, busId: trip.bus.id, tripId: trip.id }).catch((error) => {
      console.error("Trip assignment notification failed:", error instanceof Error ? error.message : String(error));
      logRedactedError("Trip assignment notification failed", error);
    });
  }
  return NextResponse.json({ success: true, assigned: parsed.data.assigned, changed });
}
