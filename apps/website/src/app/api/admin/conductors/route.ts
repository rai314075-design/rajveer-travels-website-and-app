import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";

const conductorSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(100),
  assignedBusId: z.string().trim().min(1).nullable().optional(),
  assignedTripId: z.string().trim().min(1).nullable().optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const conductors = await prisma.user.findMany({
    where: { role: "CONDUCTOR" },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      isActive: true,
      assignedBusId: true,
      assignedTripId: true,
      assignedBus: { select: { busNumber: true } },
      assignedTrip: { select: { departureTime: true, bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ conductors });
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = conductorSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { password, ...details } = parsed.data;
  const email = details.email.toLowerCase();
  if (details.assignedBusId && !(await prisma.bus.findUnique({ where: { id: details.assignedBusId }, select: { id: true } }))) {
    return NextResponse.json({ error: "Assigned bus not found." }, { status: 404 });
  }
  if (details.assignedTripId) {
    const trip = await prisma.trip.findUnique({ where: { id: details.assignedTripId }, select: { id: true, busId: true } });
    if (!trip) return NextResponse.json({ error: "Assigned trip not found." }, { status: 404 });
    if (details.assignedBusId && details.assignedBusId !== trip.busId) {
      return NextResponse.json({ error: "The assigned trip must use the assigned bus." }, { status: 400 });
    }
  }

  try {
    const conductor = await prisma.user.create({
      data: {
        ...details,
        email,
        password: await bcrypt.hash(password, 12),
        role: "CONDUCTOR",
        isActive: true,
      },
      select: { id: true, name: true, phone: true, email: true, isActive: true, assignedBusId: true, assignedTripId: true },
    });
    return NextResponse.json({ conductor }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    console.error("Failed to create conductor", error);
    return NextResponse.json({ error: "Could not create conductor." }, { status: 500 });
  }
}
