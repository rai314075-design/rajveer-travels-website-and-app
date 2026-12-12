import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";

const roleSchema = z.object({
  role: z.enum(["USER", "CONDUCTOR", "ADMIN", "user", "conductor", "admin"])
    .transform((value): "USER" | "CONDUCTOR" | "ADMIN" => {
      if (value === "user" || value === "USER") return "USER";
      if (value === "conductor" || value === "CONDUCTOR") return "CONDUCTOR";
      return "ADMIN";
    }),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const parsed = roleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "A valid user role is required." }, { status: 400 });
  if (params.id === guard.user.id) {
    return NextResponse.json({ error: "You cannot change your own role." }, { status: 403 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: params.id },
        select: { id: true, role: true },
      });
      if (!target) return { kind: "not-found" as const };

      if (target.role === "ADMIN" && parsed.data.role !== "ADMIN") {
        const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
        if (adminCount <= 1) return { kind: "last-admin" as const };
      }

      const user = await tx.user.update({
        where: { id: target.id },
        data: { role: parsed.data.role },
        select: { id: true, name: true, email: true, phone: true, role: true },
      });
      return { kind: "updated" as const, user };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return NextResponse.json({ error: "User not found." }, { status: 404 });
    if (result.kind === "last-admin") return NextResponse.json({ error: "The last admin cannot be removed." }, { status: 409 });
    return NextResponse.json({ user: result.user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "The user roles changed concurrently. Please retry." }, { status: 409 });
    }
    console.error("Could not update user role", error);
    return NextResponse.json({ error: "Could not update user role." }, { status: 500 });
  }
}
