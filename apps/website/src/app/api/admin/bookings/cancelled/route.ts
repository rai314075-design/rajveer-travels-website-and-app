import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";

export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const result = await prisma.booking.deleteMany({
    where: { status: "CANCELLED", ...ownedBookingWhere(guard.user) },
  });

  return NextResponse.json({ success: true, deletedCount: result.count });
}
