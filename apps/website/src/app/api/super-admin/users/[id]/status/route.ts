import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { writeAuditLog } from "@/lib/auditLog";
import { createUserNotification } from "@/lib/userNotifications";
import { revokeAllWebSessions } from "@/lib/webSession";
import { isValidRecordId } from "@/lib/recordId";

const schema = z.object({ isActive: z.boolean() });

// Only the seeded main admin may block or restore an account.
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  if (params.id === guard.user.id) return NextResponse.json({ error: "You cannot block your own account." }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "isActive must be true or false." }, { status: 400 });

  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.user.findUnique({ where: { id: params.id }, select: { id: true, isActive: true, role: true } });
    if (!current) return null;
    const user = await tx.user.update({ where: { id: current.id }, data: { isActive: parsed.data.isActive }, select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true } });
    await writeAuditLog(tx, { actorId: guard.user.id, action: parsed.data.isActive ? "USER_UNBLOCKED" : "USER_BLOCKED", targetId: user.id, before: { isActive: current.isActive }, after: { isActive: user.isActive } });
    if (parsed.data.isActive) {
      await createUserNotification({
        userId: user.id,
        type: "role_changed",
        title: "Account restored",
        message: "Your account has been restored and is active again.",
        link: "/profile",
      });
    }
    return user;
  });
  if (result && !result.isActive) await revokeAllWebSessions(result.id);
  return result ? NextResponse.json({ user: result }) : NextResponse.json({ error: "User not found." }, { status: 404 });
}
