import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { RegisterRequestSchema, logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { authLimiter, authUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null);
  const parsed = RegisterRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const name = parsed.data.name.trim();
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const password = parsed.data.password;
  const phone = parsed.data.phone ? parsed.data.phone.replace(/[^\d+]/g, "") : undefined;

  const [rate, userRate] = await Promise.all([
    authLimiter.limit(),
    authUserHourlyLimiter.limit(normalizedEmail),
  ]);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);

  try {
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
    if (existing) {
      return NextResponse.json({ error: "Email already in use." }, { status: 409 });
    }

    const hashed = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name, email: normalizedEmail, password: hashed, phone, emailVerified: false, role: "USER" },
      select: { id: true, name: true, email: true },
    });

    const response = NextResponse.json({ user }, { status: 201 });
    Object.entries(rate.headers).forEach(([key, value]) => response.headers.set(key, value));
    Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Email already in use." }, { status: 409 });
    }
    logRedactedError("Unable to register user", error);
    return NextResponse.json({ error: "Unable to create account right now." }, { status: 500 });
  }
}
