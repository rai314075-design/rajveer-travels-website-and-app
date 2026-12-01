import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/sold-out-buses/[id]/re-open
 * Clears the sold-out marker after an admin has added capacity. Existing
 * bookings are never modified by this action.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Log in to manage sold-out buses" }, { status: 401 });
  const admin = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { role: true } });
  if (admin?.role !== "ADMIN") return NextResponse.json({ error: "Admin access required" }, { status: 403 });

  const bus = await prisma.bus.findUnique({ where: { id: params.id }, select: { id: true, isSoldOut: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  await prisma.bus.update({ where: { id: params.id }, data: { isSoldOut: false, soldOutAt: null } });

  return NextResponse.json({ success: true, reOpened: true });
}
