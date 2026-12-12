import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export async function isConductor(_req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };

  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      id: true,
      role: true,
      isActive: true,
      conductorBuses: { select: { busId: true } },
    },
  });
  if (!user || !user.isActive || (user.role !== "CONDUCTOR" && user.role !== "SUPER_ADMIN")) {
    return { ok: false as const, status: 403, message: "Conductor access required" };
  }
  return { ok: true as const, user: { ...user, assignedBusIds: user.conductorBuses.map((assignment) => assignment.busId) } };
}
