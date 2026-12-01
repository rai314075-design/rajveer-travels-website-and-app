import { prisma } from "@/lib/prisma";
import { NextRequest } from "next/server";
import { getCustomSession } from "@/lib/session";

// Confirms the current Auth0 session maps to a Postgres User with role=ADMIN.
// Every /api/admin/* route calls this first and bails out with 401/403 if it fails.
export async function requireAdmin(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };

  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user || (user.role !== "ADMIN" && user.role !== "CONDUCTOR")) {
    return { ok: false as const, status: 403, message: "Admin access required" };
  }
  return { ok: true as const, user };
}

export async function requireSuperAdmin(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard;
  if (!guard.user.isSuperAdmin) {
    return { ok: false as const, status: 403, message: "Only the first admin can manage admins" };
  }
  return guard;
}
