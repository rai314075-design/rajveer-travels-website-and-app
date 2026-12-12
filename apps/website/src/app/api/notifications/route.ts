import { NextRequest, NextResponse } from "next/server";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { getCustomSession } from "@/lib/session";
import { z } from "zod";
import mongoose from "mongoose";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view notifications" }, { status: 401 });
  const parsed = z.object({ page: z.coerce.number().int().min(1).default(1), unread: z.enum(["true", "false"]).optional() }).safeParse({ page: request.nextUrl.searchParams.get("page") ?? "1", unread: request.nextUrl.searchParams.get("unread") ?? undefined });
  if (!parsed.success) return NextResponse.json({ error: "Invalid notification page or filter" }, { status: 400 });
  await connectMongo();
  const filter = { userId: user.id, ...(parsed.data.unread === "true" ? { read: false } : {}) };
  const pageSize = 20;
  const [notifications, total, unread] = await Promise.all([
    Notification.find(filter).select("type title message read link busId tripId bookingId complaintId meta createdAt").sort({ createdAt: -1 }).skip((parsed.data.page - 1) * pageSize).limit(pageSize).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: user.id, read: false }),
  ]);
  return NextResponse.json({ notifications, unread, page: parsed.data.page, pageSize, total, totalPages: Math.ceil(total / pageSize) });
}

export async function PATCH(req: NextRequest) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  await connectMongo();
  if (body.all) await Notification.updateMany({ userId: user.id, read: false }, { $set: { read: true } });
  else if (typeof body.id === "string") {
    if (!mongoose.isValidObjectId(body.id)) return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });
    const result = await Notification.updateOne({ _id: body.id, userId: user.id }, { $set: { read: true } });
    if (!result.matchedCount) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
