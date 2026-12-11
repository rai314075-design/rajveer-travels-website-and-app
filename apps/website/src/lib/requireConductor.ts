import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export async function requireConductor(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return { ok: false as const, status: 401, message: "Not logged in" };

  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      id: true,
      role: true,
      isActive: true,
      assignedBusId: true,
      assignedTripId: true,
    },
  });
  if (!user || !user.isActive || (user.role !== "CONDUCTOR" && user.role !== "ADMIN")) {
    return { ok: false as const, status: 403, message: "Conductor access required" };
  }
  return { ok: true as const, user };
}
