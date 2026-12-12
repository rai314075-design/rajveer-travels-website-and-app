import { NextResponse } from "next/server";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view notifications" }, { status: 401 });
  await connectMongo();
  const unread = await Notification.countDocuments({ userId: user.id, read: false });
  return NextResponse.json({ unread }, { headers: { "Cache-Control": "no-store" } });
}
