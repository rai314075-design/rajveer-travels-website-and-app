import { NextResponse } from "next/server";
import { z } from "zod";
import { logRedactedError } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { connectMongo } from "@/lib/mongodb";
import { notificationLimiter, RateLimiter } from "@/lib/rate-limiter";
import PushToken from "@/models/PushToken";

export const dynamic = "force-dynamic";

const EXPO_TOKEN_PATTERN = /^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$/;

const registerSchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: z.enum(["ios", "android", "web"]),
}).superRefine((value, ctx) => {
  if ((value.platform === "ios" || value.platform === "android") && !EXPO_TOKEN_PATTERN.test(value.token)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["token"], message: "Invalid Expo push token format." });
  }
});

const deleteSchema = z.object({
  token: z.string().trim().min(10).max(512),
});

export async function POST(request: Request) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to register notifications" }, { status: 401 });
  const rate = await notificationLimiter.limit(user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);

  const parsed = registerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    await connectMongo();
    await PushToken.findOneAndUpdate(
      { token: parsed.data.token },
      { ...parsed.data, userId: user.id },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    logRedactedError("Unable to register push token", error);
    return NextResponse.json({ error: "Unable to register notifications right now." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to unregister notifications" }, { status: 401 });
  const rate = await notificationLimiter.limit(user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid device token" }, { status: 400 });

  try {
    await connectMongo();
    await PushToken.deleteOne({ token: parsed.data.token, userId: user.id });
    return NextResponse.json({ success: true });
  } catch (error) {
    logRedactedError("Unable to unregister push token", error);
    return NextResponse.json({ error: "Unable to unregister notifications right now." }, { status: 500 });
  }
}
