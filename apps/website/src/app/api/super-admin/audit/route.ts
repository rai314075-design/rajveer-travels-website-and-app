import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";

const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1) });

// The main admin can review who changed role, access, bus, and assignment data.
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = querySchema.safeParse({ page: request.nextUrl.searchParams.get("page") ?? "1" });
  if (!parsed.success) return NextResponse.json({ error: "Invalid page." }, { status: 400 });
  const pageSize = 50;
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (parsed.data.page - 1) * pageSize, take: pageSize }),
    prisma.auditLog.count(),
  ]);
  const actorIds = [...new Set(items.map((item) => item.actorId))];
  const actors = await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } });
  const actorById = new Map(actors.map((actor) => [actor.id, actor]));
  return NextResponse.json({ items: items.map((item) => ({ ...item, actor: actorById.get(item.actorId) ?? null })), page: parsed.data.page, pageSize, total, totalPages: Math.ceil(total / pageSize) }, { headers: { "Cache-Control": "private, no-store" } });
}
