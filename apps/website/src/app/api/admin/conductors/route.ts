import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBusWhere } from "@/lib/ownership";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isValidRecordId } from "@/lib/recordId";
import { writeAuditLog } from "@/lib/auditLog";

export const dynamic = "force-dynamic";

const querySchema = z.object({ search: z.string().trim().max(100).default(""), page: z.coerce.number().int().min(1).default(1) });
const assignmentSchema = z.object({
  busId: z.string().trim().refine(isValidRecordId, "Invalid bus ID"),
  conductorId: z.string().trim().refine(isValidRecordId, "Invalid conductor ID"),
  assigned: z.boolean(),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const rate = await adminLimiter.limit(guard.user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);

  const parsed = querySchema.safeParse({ search: request.nextUrl.searchParams.get("search") ?? "", page: request.nextUrl.searchParams.get("page") ?? "1" });
  if (!parsed.success) return NextResponse.json({ error: "Invalid search or page." }, { status: 400 });
  const pageSize = 25;
  const userWhere = { role: "CONDUCTOR" as const, ...(parsed.data.search ? { OR: [ { name: { contains: parsed.data.search, mode: "insensitive" as const } }, { email: { contains: parsed.data.search, mode: "insensitive" as const } }, { phone: { contains: parsed.data.search, mode: "insensitive" as const } } ] } : {}) };
  try {
    const [buses, conductors, total] = await Promise.all([
      prisma.bus.findMany({ where: { isActive: true, deletedAt: null, ...ownedBusWhere(guard.user) }, select: { id: true, busNumber: true, conductors: { select: { conductor: { select: { id: true, name: true, email: true, phone: true, isActive: true } } } } }, orderBy: { busNumber: "asc" } }),
      prisma.user.findMany({ where: userWhere, select: { id: true, name: true, email: true, phone: true, isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (parsed.data.page - 1) * pageSize, take: pageSize }),
      prisma.user.count({ where: userWhere }),
    ]);
    return NextResponse.json({ buses, conductors, page: parsed.data.page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
  } catch (error) {
    logRedactedError("Could not load conductors", error);
    return NextResponse.json({ error: "Could not load conductors." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const rate = await adminLimiter.limit(guard.user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);

  const parsed = assignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const bus = await prisma.bus.findFirst({ where: { id: parsed.data.busId, isActive: true, ...ownedBusWhere(guard.user) }, select: { id: true, busNumber: true, ownerId: true } });
    if (!bus) return NextResponse.json({ error: "Bus not found." }, { status: 404 });
    const conductor = await prisma.user.findFirst({ where: { id: parsed.data.conductorId, role: "CONDUCTOR", isActive: true }, select: { id: true, name: true } });
    if (!conductor) return NextResponse.json({ error: "Active conductor not found." }, { status: 404 });

    await prisma.$transaction(async (tx) => {
      if (parsed.data.assigned) {
        await tx.busConductor.upsert({ where: { busId_conductorId: { busId: bus.id, conductorId: conductor.id } }, create: { busId: bus.id, conductorId: conductor.id }, update: {} });
      } else {
        await tx.busConductor.deleteMany({ where: { busId: bus.id, conductorId: conductor.id } });
      }
      await writeAuditLog(tx, { actorId: guard.user.id, action: parsed.data.assigned ? "CONDUCTOR_ASSIGNED" : "CONDUCTOR_UNASSIGNED", targetId: bus.id, before: { conductorId: conductor.id, conductorName: conductor.name, busNumber: bus.busNumber }, after: { assigned: parsed.data.assigned, ownerId: bus.ownerId } });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logRedactedError("Could not update conductor assignment", error);
    return NextResponse.json({ error: "Could not update conductor assignment." }, { status: 500 });
  }
}
