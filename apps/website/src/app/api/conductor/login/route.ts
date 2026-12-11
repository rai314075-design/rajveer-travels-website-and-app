import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { signMobileToken } from "@/lib/mobileToken";
import { authLimiter, authUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(100),
});

export async function POST(req: NextRequest) {
  const rateResult = await authLimiter.limit();
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const parsed = loginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Valid email and password are required." }, { status: 400 });

  const email = parsed.data.email.toLowerCase();
  const userRate = await authUserHourlyLimiter.limit(email);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.password || user.role !== "CONDUCTOR" || !user.isActive) {
    return NextResponse.json({ error: "Invalid conductor credentials." }, { status: 401 });
  }
  if (!(await bcrypt.compare(parsed.data.password, user.password))) {
    return NextResponse.json({ error: "Invalid conductor credentials." }, { status: 401 });
  }
  if (user.bannedUntil && user.bannedUntil > new Date()) {
    return NextResponse.json({ error: "This account is suspended." }, { status: 403 });
  }

  const response = NextResponse.json({
    token: signMobileToken(user.id),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
  response.cookies.set("session_token", Buffer.from(`${user.id}:${Date.now()}`).toString("base64"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
    path: "/",
  });
  Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
  Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
