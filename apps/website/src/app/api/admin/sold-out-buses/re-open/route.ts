import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { isValidRecordId } from "@/lib/recordId";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/sold-out-buses/[id]/re-open
 * Clears the sold-out marker after an admin has added capacity. Existing
 * bookings are never modified by this action.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid bus ID" }, { status: 400 });

  const bus = await prisma.bus.findUnique({ where: { id: params.id }, select: { id: true, isSoldOut: true } });
  if (!bus) return NextResponse.json({ error: "Bus not found" }, { status: 404 });
  await prisma.bus.update({ where: { id: params.id }, data: { isSoldOut: false, soldOutAt: null } });

  return NextResponse.json({ success: true, reOpened: true });
}
