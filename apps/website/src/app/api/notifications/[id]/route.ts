import { NextRequest, NextResponse } from "next/server";
import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { getCustomSession } from "@/lib/session";
import mongoose from "mongoose";

export async function PATCH(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  if (!mongoose.isValidObjectId(params.id)) return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });
  await connectMongo();
  const result = await Notification.updateOne({ _id: params.id, userId: user.id }, { $set: { read: true } });
  if (!result.matchedCount) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to update notifications" }, { status: 401 });
  if (!mongoose.isValidObjectId(params.id)) return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });
  await connectMongo();
  const result = await Notification.deleteOne({ _id: params.id, userId: user.id });
  if (!result.deletedCount) return NextResponse.json({ error: "Notification not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}
