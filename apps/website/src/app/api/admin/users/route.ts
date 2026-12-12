import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  search: z.string().trim().max(100).default(""),
  role: z.enum(["USER", "CONDUCTOR", "ADMIN", "SUPER_ADMIN", "user", "conductor", "admin", "super_admin"])
    .transform((value): "USER" | "CONDUCTOR" | "ADMIN" | "SUPER_ADMIN" => {
      if (value === "user" || value === "USER") return "USER";
      if (value === "conductor" || value === "CONDUCTOR") return "CONDUCTOR";
      if (value === "super_admin" || value === "SUPER_ADMIN") return "SUPER_ADMIN";
      return "ADMIN";
    })
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
});

const pageSize = 20;

export async function GET(req: NextRequest) {
  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const params = req.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    search: params.get("search") ?? "",
    role: params.get("role") || undefined,
    page: params.get("page") ?? "1",
  });
  if (!parsed.success) return NextResponse.json({ error: "Invalid search, role, or page." }, { status: 400 });

  const { search, role, page } = parsed.data;
  const where = {
    ...(role ? { role } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { email: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [users, total, grouped] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true, isActive: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
    prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(grouped.map((item) => [item.role, item._count._all]));
  return NextResponse.json({
    users,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    currentUserId: guard.user.id,
    counts: {
      totalUsers: Object.values(counts).reduce((sum, count) => sum + count, 0),
      passengers: counts.USER ?? 0,
      conductors: counts.CONDUCTOR ?? 0,
      secondaryAdmins: counts.ADMIN ?? 0,
      mainAdmins: counts.SUPER_ADMIN ?? 0,
    },
  });
}
