import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
export const dynamic = "force-dynamic";


const schema = z.object({ channel: z.enum(["EMAIL", "SMS"]) });

export async function PATCH(req: NextRequest) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const user = guard.user;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Choose email or SMS" }, { status: 400 });
  if (parsed.data.channel === "SMS" && !user.phone) return NextResponse.json({ error: "Add a phone number to your profile before choosing SMS" }, { status: 400 });
  const updated = await prisma.user.update({ where: { id: user.id }, data: { notificationChannel: parsed.data.channel }, select: { notificationChannel: true } });
  return NextResponse.json(updated);
}
