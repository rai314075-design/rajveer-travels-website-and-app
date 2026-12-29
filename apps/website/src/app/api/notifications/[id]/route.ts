import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { logRedactedError } from "@rajveer/shared";
import { connectMongo } from "@/lib/mongodb";
import { notificationLimiter, RateLimiter } from "@/lib/rate-limiter";
import Notification from "@/models/Notification";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function PATCH(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  const rate = await notificationLimiter.limit(user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  if (!mongoose.isValidObjectId(params.id)) return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });

  try {
    await connectMongo();
    const result = await Notification.updateOne({ _id: params.id, userId: user.id }, { $set: { read: true } });
    if (!result.matchedCount) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    logRedactedError("Unable to update notification", error);
    return NextResponse.json({ error: "Unable to update notification right now." }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  const rate = await notificationLimiter.limit(user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  if (!mongoose.isValidObjectId(params.id)) return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });

  try {
    await connectMongo();
    const result = await Notification.deleteOne({ _id: params.id, userId: user.id });
    if (!result.deletedCount) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    logRedactedError("Unable to delete notification", error);
    return NextResponse.json({ error: "Unable to delete notification right now." }, { status: 500 });
  }
}
