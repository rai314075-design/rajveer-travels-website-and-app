import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { writeAuditLog } from "@/lib/auditLog";
import { createUserNotification } from "@/lib/userNotifications";
import { revokeAllWebSessions } from "@/lib/webSession";
import { isValidRecordId } from "@/lib/recordId";
import { logRedactedError } from "@rajveer/shared";

const roleSchema = z.object({
  role: z.enum(["USER", "CONDUCTOR", "ADMIN", "user", "conductor", "admin"])
    .transform((value): "USER" | "CONDUCTOR" | "ADMIN" => {
      if (value === "user" || value === "USER") return "USER";
      if (value === "conductor" || value === "CONDUCTOR") return "CONDUCTOR";
      return "ADMIN";
  }),
  assetDisposition: z.enum(["TRANSFER_TO_MAIN_ADMIN", "DEACTIVATE"]).optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });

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
      if (target.role === "ADMIN" && parsed.data.role !== "ADMIN" && !parsed.data.assetDisposition) {
        return { kind: "asset-disposition-required" as const };
      }

      if (target.role === "SUPER_ADMIN") {
        const mainAdminCount = await tx.user.count({ where: { role: "SUPER_ADMIN" } });
        if (mainAdminCount <= 1) return { kind: "last-main-admin" as const };
      }

      if (target.role === "ADMIN" && parsed.data.role !== "ADMIN") {
        const owns = await tx.bus.count({ where: { ownerId: target.id } });
        if (parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN") {
          await Promise.all([
            tx.bus.updateMany({ where: { ownerId: target.id }, data: { ownerId: guard.user.id } }),
            tx.route.updateMany({ where: { ownerId: target.id }, data: { ownerId: guard.user.id } }),
            tx.vehicle.updateMany({ where: { ownerId: target.id }, data: { ownerId: guard.user.id } }),
          ]);
        } else {
          await Promise.all([
            tx.bus.updateMany({ where: { ownerId: target.id }, data: { isActive: false } }),
            tx.trip.updateMany({ where: { bus: { ownerId: target.id } }, data: { isActive: false } }),
            tx.route.updateMany({ where: { ownerId: target.id }, data: { isActive: false } }),
            tx.vehicle.updateMany({ where: { ownerId: target.id }, data: { isActive: false } }),
          ]);
        }
        if (owns > 0) await writeAuditLog(tx, {
          actorId: guard.user.id,
          action: parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN" ? "OPERATOR_ASSETS_TRANSFERRED" : "OPERATOR_ASSETS_DEACTIVATED",
          targetId: target.id,
          before: { ownerId: target.id, busCount: owns },
          after: parsed.data.assetDisposition === "TRANSFER_TO_MAIN_ADMIN" ? { ownerId: guard.user.id, busCount: owns } : { isActive: false, busCount: owns },
        });
      }

      const user = await tx.user.update({
        where: { id: target.id },
        data: { role: parsed.data.role },
        select: { id: true, name: true, email: true, phone: true, role: true },
      });
      await writeAuditLog(tx, {
        actorId: guard.user.id,
        action: "USER_ROLE_CHANGED",
        targetId: target.id,
        before: { role: target.role },
        after: { role: user.role },
      });
      return { kind: "updated" as const, user };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return NextResponse.json({ error: "User not found." }, { status: 404 });
    if (result.kind === "asset-disposition-required") return NextResponse.json({ error: "Choose whether to transfer this operator's buses and related records to the main admin or deactivate them before demoting this account." }, { status: 409 });
    if (result.kind === "last-main-admin") return NextResponse.json({ error: "The last main admin cannot be demoted." }, { status: 409 });
    if (result.kind === "updated") {
      await revokeAllWebSessions(result.user.id);
      // Send MongoDB notification outside the Postgres Serializable transaction.
      await createUserNotification({
        userId: result.user.id,
        type: "role_changed",
        title: "Account role changed",
        message: `Your account role is now ${result.user.role === "ADMIN" ? "Secondary Admin" : result.user.role === "CONDUCTOR" ? "Conductor" : "User"}.`,
        link: "/profile",
      }).catch((error) => logRedactedError("Could not send role change notification", error));
    }
    return NextResponse.json({ user: result.user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "The user roles changed concurrently. Please retry." }, { status: 409 });
    }
    logRedactedError("Could not update user role", error);
    return NextResponse.json({ error: "Could not update user role." }, { status: 500 });
  }
}
