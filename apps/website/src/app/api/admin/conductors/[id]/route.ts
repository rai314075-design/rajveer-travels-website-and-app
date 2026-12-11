import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";

const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/).optional(),
  email: z.string().trim().email().max(254).optional(),
  password: z.string().min(8).max(100).optional(),
  isActive: z.boolean().optional(),
  assignedBusId: z.string().trim().min(1).nullable().optional(),
  assignedTripId: z.string().trim().min(1).nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = updateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (Object.keys(parsed.data).length === 0) return NextResponse.json({ error: "At least one field is required." }, { status: 400 });

  const existing = await prisma.user.findFirst({
    where: { id: params.id, role: "CONDUCTOR" },
    select: { id: true, assignedBusId: true, assignedTripId: true },
  });
  if (!existing) return NextResponse.json({ error: "Conductor not found." }, { status: 404 });

  const { password, ...fields } = parsed.data;
  const assignedBusId = fields.assignedBusId === undefined ? existing.assignedBusId : fields.assignedBusId;
  const assignedTripId = fields.assignedTripId === undefined ? existing.assignedTripId : fields.assignedTripId;
  if (assignedBusId) {
    const bus = await prisma.bus.findUnique({ where: { id: assignedBusId }, select: { id: true } });
    if (!bus) return NextResponse.json({ error: "Assigned bus not found." }, { status: 404 });
  }
  if (assignedTripId) {
    const trip = await prisma.trip.findUnique({ where: { id: assignedTripId }, select: { id: true, busId: true } });
    if (!trip) return NextResponse.json({ error: "Assigned trip not found." }, { status: 404 });
    if (assignedBusId && assignedBusId !== trip.busId) {
      return NextResponse.json({ error: "The assigned trip must use the assigned bus." }, { status: 400 });
    }
  }

  try {
    const conductor = await prisma.user.update({
      where: { id: params.id },
      data: {
        ...fields,
        ...(fields.email ? { email: fields.email.toLowerCase() } : {}),
        ...(password ? { password: await bcrypt.hash(password, 12) } : {}),
      },
      select: { id: true, name: true, phone: true, email: true, isActive: true, assignedBusId: true, assignedTripId: true },
    });
    return NextResponse.json({ conductor });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    console.error("Failed to update conductor", error);
    return NextResponse.json({ error: "Could not update conductor." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const existing = await prisma.user.findFirst({ where: { id: params.id, role: "CONDUCTOR" }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: "Conductor not found." }, { status: 404 });
  try {
    await prisma.user.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return NextResponse.json({ error: "This conductor has related records. Deactivate the account instead." }, { status: 409 });
    }
    console.error("Failed to delete conductor", error);
    return NextResponse.json({ error: "Could not delete conductor." }, { status: 500 });
  }
}
