import { NextResponse } from "next/server";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { getCustomSession } from "@/lib/session";

export async function PATCH() {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  await connectMongo();
  await Notification.updateMany({ userId: user.id, read: false }, { $set: { read: true } });
  return NextResponse.json({ success: true });
}
