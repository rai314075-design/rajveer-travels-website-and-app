import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { writeAuditLog } from "@/lib/auditLog";
import { createUserNotification } from "@/lib/userNotifications";
import { revokeAllWebSessions } from "@/lib/webSession";

const schema = z.object({
  userIds: z.array(z.string().min(1)).min(1),
  role: z.enum(["USER", "CONDUCTOR", "ADMIN", "user", "conductor", "admin"]).transform((role) => role.toUpperCase() as "USER" | "CONDUCTOR" | "ADMIN"),
  assetDisposition: z.enum(["TRANSFER_TO_MAIN_ADMIN", "DEACTIVATE"]).optional(),
});

// One transaction applies the same uncapped role change to every selected user.
export async function PATCH(request: NextRequest) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select users and a valid role." }, { status: 400 });
  if (parsed.data.userIds.includes(guard.user.id)) return NextResponse.json({ error: "You cannot change your own role." }, { status: 403 });

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const targets = await tx.user.findMany({ where: { id: { in: parsed.data.userIds } }, select: { id: true, role: true } });
      if (targets.length !== new Set(parsed.data.userIds).size) throw new Error("One or more selected users could not be found.");
      const demotedMainAdmins = targets.filter((user) => user.role === "SUPER_ADMIN");
      if (demotedMainAdmins.length) {
        const remaining = await tx.user.count({ where: { role: "SUPER_ADMIN", id: { notIn: demotedMainAdmins.map((user) => user.id) } } });
        if (remaining === 0) throw new Error("The last main admin cannot be demoted.");
      }

      const demotedOperators = targets.filter((user) => user.role === "ADMIN");
      if (demotedOperators.length && parsed.data.role !== "ADMIN" && !parsed.data.assetDisposition) {
        throw new Error("Choose whether to transfer operator assets to the main admin or deactivate them before demoting these accounts.");
      }
      for (const operator of demotedOperators) {
        const busCount = await tx.bus.count({ where: { ownerId: operator.id } });
        if (parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN") {
          await Promise.all([
            tx.bus.updateMany({ where: { ownerId: operator.id }, data: { ownerId: guard.user.id } }),
            tx.route.updateMany({ where: { ownerId: operator.id }, data: { ownerId: guard.user.id } }),
            tx.vehicle.updateMany({ where: { ownerId: operator.id }, data: { ownerId: guard.user.id } }),
          ]);
        } else if (parsed.data.assetDisposition === "DEACTIVATE") {
          await Promise.all([
            tx.bus.updateMany({ where: { ownerId: operator.id }, data: { isActive: false } }),
            tx.trip.updateMany({ where: { bus: { ownerId: operator.id } }, data: { isActive: false } }),
            tx.route.updateMany({ where: { ownerId: operator.id }, data: { isActive: false } }),
            tx.vehicle.updateMany({ where: { ownerId: operator.id }, data: { isActive: false } }),
          ]);
        }
        if (busCount) await writeAuditLog(tx, { actorId: guard.user.id, action: parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN" ? "OPERATOR_ASSETS_TRANSFERRED" : "OPERATOR_ASSETS_DEACTIVATED", targetId: operator.id, before: { ownerId: operator.id, busCount }, after: parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN" ? { ownerId: guard.user.id, busCount } : { isActive: false, busCount } });
      }

      const rows = await Promise.all(targets.map(async (target) => {
        const user = await tx.user.update({ where: { id: target.id }, data: { role: parsed.data.role }, select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true } });
        await writeAuditLog(tx, { actorId: guard.user.id, action: "USER_ROLE_CHANGED", targetId: user.id, before: { role: target.role }, after: { role: user.role } });
        await createUserNotification({
          userId: user.id,
          type: "role_changed",
          title: "Account role changed",
          message: `Your account role is now ${user.role === "ADMIN" ? "Secondary Admin" : user.role === "CONDUCTOR" ? "Conductor" : "User"}.`,
          link: "/profile",
        });
        return user;
      }));
      return rows;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await Promise.all(updated.map((user) => revokeAllWebSessions(user.id)));
    return NextResponse.json({ users: updated });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return NextResponse.json({ error: "Roles changed concurrently. Please retry." }, { status: 409 });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update roles." }, { status: 409 });
  }
}
