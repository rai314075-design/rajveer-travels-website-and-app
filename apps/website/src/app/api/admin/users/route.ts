import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  search: z.string().trim().max(100).default(""),
  role: z.enum(["USER", "CONDUCTOR", "ADMIN", "user", "conductor", "admin"])
    .transform((value): "USER" | "CONDUCTOR" | "ADMIN" => {
      if (value === "user" || value === "USER") return "USER";
      if (value === "conductor" || value === "CONDUCTOR") return "CONDUCTOR";
      return "ADMIN";
    })
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
});

const pageSize = 20;

export async function GET(req: NextRequest) {
  const guard = await requireAdmin(req);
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
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, phone: true, role: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  return NextResponse.json({
    users,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    currentUserId: guard.user.id,
  });
}
