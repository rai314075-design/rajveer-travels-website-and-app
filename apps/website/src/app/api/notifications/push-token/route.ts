import { NextResponse } from "next/server";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { connectMongo } from "@/lib/mongodb";
import PushToken from "@/models/PushToken";

const schema = z.object({
  token: z.string().min(10),
  platform: z.enum(["ios", "android", "web"]),
});

export async function POST(request: Request) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to register notifications" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  await connectMongo();
  await PushToken.findOneAndUpdate(
    { token: parsed.data.token },
    { ...parsed.data, userId: user.id },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to unregister notifications" }, { status: 401 });
  const parsed = z.object({ token: z.string().min(10) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid device token" }, { status: 400 });
  await connectMongo();
  await PushToken.deleteOne({ token: parsed.data.token, userId: user.id });
  return NextResponse.json({ success: true });
}
