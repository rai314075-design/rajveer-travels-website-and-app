import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { isValidRecordId } from "@/lib/recordId";

export const dynamic = "force-dynamic";

const allowedResources = ["dashboard", "buses", "trips", "bookings", "conductors", "complaints", "notifications"] as const;

export async function GET(request: NextRequest, { params }: { params: { adminId: string; resource: string } }) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.adminId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!z.enum(allowedResources).safeParse(params.resource).success) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const admin = await prisma.user.findFirst({
    where: { id: params.adminId, role: "ADMIN" },
    select: { id: true, name: true, email: true },
  });
  if (!admin) return NextResponse.json({ error: "Secondary admin not found" }, { status: 404 });

  const resource = params.resource;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") || 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get("pageSize") || 50) || 50));

  if (resource === "dashboard") {
    const [buses, trips, bookings, conductors, revenue] = await Promise.all([
      prisma.bus.count({ where: { ownerId: admin.id, isActive: true, deletedAt: null } }),
      prisma.trip.count({ where: { isActive: true, deletedAt: null, bus: { ownerId: admin.id, deletedAt: null } } }),
      prisma.booking.count({ where: { trip: { bus: { ownerId: admin.id } } } }),
      prisma.busConductor.findMany({ where: { bus: { ownerId: admin.id } }, distinct: ["conductorId"], select: { conductor: { select: { id: true, name: true, email: true } } }, take: 10 }),
      prisma.payment.aggregate({ where: { status: "PAID", booking: { is: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, trip: { bus: { ownerId: admin.id } } } } }, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    const monthStart = new Date();
    monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const monthRevenue = await prisma.payment.aggregate({ where: { status: "PAID", createdAt: { gte: monthStart }, booking: { is: { trip: { bus: { ownerId: admin.id } } } } }, _sum: { amount: true } });
    return NextResponse.json({ admin, buses, trips, bookings, conductors, revenue: Number(revenue._sum.amount ?? 0), paidPayments: revenue._count._all, monthRevenue: Number(monthRevenue._sum.amount ?? 0) });
  }

  if (resource === "buses") {
    const [items, total] = await Promise.all([
      prisma.bus.findMany({ where: { ownerId: admin.id, deletedAt: null }, select: { id: true, busNumber: true, type: true, totalSeats: true, isActive: true, trips: { where: { deletedAt: null }, select: { id: true, departureTime: true, route: { select: { source: true, destination: true } } }, orderBy: { departureTime: "desc" }, take: 5 } }, orderBy: { busNumber: "asc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.bus.count({ where: { ownerId: admin.id, deletedAt: null } }),
    ]);
    return NextResponse.json({ admin, items, page, pageSize, total });
  }
  if (resource === "trips") {
    const where = { deletedAt: null, bus: { ownerId: admin.id, deletedAt: null } };
    const [items, total] = await Promise.all([
      prisma.trip.findMany({ where, select: { id: true, departureTime: true, arrivalTime: true, fare: true, isActive: true, bus: { select: { id: true, busNumber: true } }, route: { select: { source: true, destination: true } }, _count: { select: { bookings: true } } }, orderBy: { departureTime: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.trip.count({ where }),
    ]);
    return NextResponse.json({ admin, items, page, pageSize, total });
  }
  if (resource === "bookings") {
    const where = { trip: { bus: { ownerId: admin.id } } };
    const [items, total] = await Promise.all([
      prisma.booking.findMany({ where, select: { id: true, bookingCode: true, status: true, paymentStatus: true, totalAmount: true, createdAt: true, user: { select: { name: true } }, trip: { select: { departureTime: true, bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } } } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.booking.count({ where }),
    ]);
    return NextResponse.json({ admin, items, page, pageSize, total });
  }
  if (resource === "conductors") {
    const [items, total] = await Promise.all([
      prisma.busConductor.findMany({ where: { bus: { ownerId: admin.id } }, select: { assignedAt: true, bus: { select: { id: true, busNumber: true } }, conductor: { select: { id: true, name: true, email: true, isActive: true } } }, orderBy: { assignedAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.busConductor.count({ where: { bus: { ownerId: admin.id } } }),
    ]);
    return NextResponse.json({ admin, items, page, pageSize, total });
  }
  if (resource === "complaints") {
    const where = { booking: { is: { trip: { is: { bus: { is: { ownerId: admin.id } } } } } } };
    const [items, total] = await Promise.all([
      prisma.complaint.findMany({ where, select: { id: true, category: true, message: true, status: true, createdAt: true, user: { select: { name: true } }, booking: { select: { trip: { select: { bus: { select: { busNumber: true } }, route: { select: { source: true, destination: true } } } } } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.complaint.count({ where }),
    ]);
    return NextResponse.json({ admin, items, page, pageSize, total });
  }
  await connectMongo();
  const [items, total] = await Promise.all([
    Notification.find({ userId: admin.id }).select("type title message read link busId tripId bookingId complaintId createdAt").sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Notification.countDocuments({ userId: admin.id }),
  ]);
  return NextResponse.json({ admin, items, page, pageSize, total });
}
