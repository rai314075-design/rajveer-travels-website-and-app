import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { writeAuditLog } from "@/lib/auditLog";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { createUserNotification } from "@/lib/userNotifications";
import { revokeAllWebSessions } from "@/lib/webSession";
import { isValidRecordId } from "@/lib/recordId";

export const dynamic = "force-dynamic";

const schema = z.object({ isActive: z.boolean() });

// Only the seeded main admin may block or restore an account.
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const rate = await adminLimiter.limit(guard.user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  if (params.id === guard.user.id) return NextResponse.json({ error: "You cannot block your own account." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "isActive must be true or false." }, { status: 400 });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id: params.id }, select: { id: true, isActive: true, role: true } });
      if (!current) return { kind: "not-found" as const };
      if (!parsed.data.isActive && current.role === "SUPER_ADMIN") {
        const activeMainAdmins = await tx.user.count({ where: { role: "SUPER_ADMIN", isActive: true } });
        if (activeMainAdmins <= 1) return { kind: "last-main-admin" as const };
      }
      const user = await tx.user.update({
        where: { id: current.id },
        data: { isActive: parsed.data.isActive },
        select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true },
      });
      await writeAuditLog(tx, {
        actorId: guard.user.id,
        action: parsed.data.isActive ? "USER_UNBLOCKED" : "USER_BLOCKED",
        targetId: user.id,
        before: { isActive: current.isActive },
        after: { isActive: user.isActive },
      });
      return { kind: "updated" as const, user };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return NextResponse.json({ error: "User not found." }, { status: 404 });
    if (result.kind === "last-main-admin") return NextResponse.json({ error: "The last active main admin cannot be blocked." }, { status: 409 });

    if (!result.user.isActive) {
      await revokeAllWebSessions(result.user.id);
    } else {
      // Send MongoDB notification outside the Postgres Serializable transaction.
      await createUserNotification({
        userId: result.user.id,
        type: "role_changed",
        title: "Account restored",
        message: "Your account has been restored and is active again.",
        link: "/profile",
      }).catch((error) => logRedactedError("Could not send account restored notification", error));
    }
    return NextResponse.json({ user: result.user });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Account status changed concurrently. Please retry." }, { status: 409 });
    }
    logRedactedError("Could not update user status", error);
    return NextResponse.json({ error: "Could not update user status." }, { status: 500 });
  }
}
