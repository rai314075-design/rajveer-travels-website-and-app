import { prisma } from "@/lib/prisma";
import { NextRequest } from "next/server";
import { getCustomSession } from "@/lib/session";

const ADMIN_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  phoneVerified: true,
  emailVerified: true,
  language: true,
  role: true,
  isActive: true,
  bannedUntil: true,
} as const;

function isNotBanned(bannedUntil: Date | null | undefined): boolean {
  return !bannedUntil || bannedUntil <= new Date();
}

// ADMIN manages its own operator account; SUPER_ADMIN can manage all operators.
export async function requireAdmin(_req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };

  const user = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: ADMIN_USER_SELECT });
  if (!user || !user.isActive || !isNotBanned(user.bannedUntil) || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    return { ok: false as const, status: 403, message: "Admin access required" };
  }
  return { ok: true as const, user };
}

// Only the seeded main administrator can manage roles, operator panels, or audits.
export async function requireSuperAdmin(_req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: ADMIN_USER_SELECT });
  if (!user || !user.isActive || !isNotBanned(user.bannedUntil) || user.role !== "SUPER_ADMIN") {
    return { ok: false as const, status: 403, message: "Main admin access required" };
  }
  return { ok: true as const, user };
}
