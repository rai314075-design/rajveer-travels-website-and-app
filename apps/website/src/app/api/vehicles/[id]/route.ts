import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { z } from "zod";
import { ownedVehicleWhere } from "@/lib/ownership";
import { isValidRecordId } from "@/lib/recordId";
export const dynamic = "force-dynamic";


const updateSchema = z.object({
  name: z.string().min(1).optional(),
  totalDecks: z.number().int().min(1).max(2).optional(),
});

/**
 * GET /api/vehicles/[id] - Get a specific vehicle
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid vehicle ID" }, { status: 400 });
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: params.id, ...ownedVehicleWhere(guard.user) },
    include: {
      seatTemplates: true,
    },
  });

  if (!vehicle) {
    return NextResponse.json({ error: "Vehicle not found" }, { status: 404 });
  }

  return NextResponse.json(vehicle);
}

/**
 * PATCH /api/vehicles/[id] - Update a vehicle (admin only)
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const guard = await requireAdmin(req);
  if (!guard.ok)
    return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid vehicle ID" }, { status: 400 });

  const body = await req.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = await prisma.vehicle.findFirst({ where: { id: params.id, ...ownedVehicleWhere(guard.user) }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: "Vehicle not found" }, { status: 404 });
  const vehicle = await prisma.vehicle.update({
    where: { id: existing.id },
    data: parsed.data,
    include: { seatTemplates: true },
  });

  return NextResponse.json(vehicle);
}

/**
 * DELETE /api/vehicles/[id] - Delete a vehicle (admin only)
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const guard = await requireAdmin(req);
  if (!guard.ok)
    return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid vehicle ID" }, { status: 400 });

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: params.id, ...ownedVehicleWhere(guard.user) },
    include: {
      trips: {
        where: { isActive: true },
        include: {
          _count: { select: { bookings: { where: { status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } } } } } },
          bookings: { where: { status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } } }, select: { id: true } },
        },
      },
    },
  });

  if (!vehicle) return NextResponse.json({ error: "Vehicle not found" }, { status: 404 });

  // Block deletion if the vehicle has upcoming trips with confirmed bookings
  const tripsWithConfirmedBookings = vehicle.trips.filter(
    (t) => t._count.bookings > 0
  );
  if (tripsWithConfirmedBookings.length > 0) {
    return NextResponse.json(
      { error: "Cancel or move the bookings first" },
      { status: 409 }
    );
  }

  await prisma.vehicle.update({
    where: { id: params.id },
    data: { isActive: false },
  });

  return NextResponse.json({ success: true });
}
