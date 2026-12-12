import { prisma } from "@/lib/prisma";
import { NextRequest } from "next/server";
import { getCustomSession } from "@/lib/session";

// ADMIN manages its own operator account; SUPER_ADMIN can manage all operators.
export async function requireAdmin(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };

  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user || !user.isActive || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    return { ok: false as const, status: 403, message: "Admin access required" };
  }
  return { ok: true as const, user };
}

// Only the seeded main administrator can manage roles, operator panels, or audits.
export async function requireSuperAdmin(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user || !user.isActive || user.role !== "SUPER_ADMIN") {
    return { ok: false as const, status: 403, message: "Main admin access required" };
  }
  return { ok: true as const, user };
}
