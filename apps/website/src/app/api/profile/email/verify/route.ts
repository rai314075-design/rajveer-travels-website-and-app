import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { emailOtpVerifyIpLimiter, emailOtpVerifyUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
export const dynamic = "force-dynamic";


export async function POST(req: NextRequest) {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const limited = await enforceUserAndIpRateLimits(sessionUser.id, emailOtpVerifyUserLimiter, emailOtpVerifyIpLimiter);
  if (limited) return limited;
  const { code } = await req.json();
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return NextResponse.json({ error: "Enter the 6-digit email verification code" }, { status: 400 });

  const user = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { email: true, emailOtpHash: true, emailOtpExpiresAt: true, emailOtpAttempts: true } });
  const now = new Date();
  if (user?.emailOtpAttempts !== undefined && user.emailOtpAttempts >= 5) {
    await prisma.user.updateMany({ where: { id: sessionUser.id }, data: { emailOtpHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0 } });
    return NextResponse.json({ error: "The email verification code is invalid or expired" }, { status: 400 });
  }
  if (!user?.emailOtpHash || !user.emailOtpExpiresAt || user.emailOtpExpiresAt < now) {
    return NextResponse.json({ error: "The email verification code is invalid or expired" }, { status: 400 });
  }
  const codeHash = createHash("sha256").update(code).digest("hex");
  const expectedHash = Buffer.from(user.emailOtpHash, "hex");
  const actualHash = Buffer.from(codeHash, "hex");
  if (expectedHash.length !== actualHash.length || !timingSafeEqual(expectedHash, actualHash)) {
    const attempt = await prisma.user.updateMany({
      where: { id: sessionUser.id, emailOtpHash: user.emailOtpHash, emailOtpExpiresAt: { gt: now }, emailOtpAttempts: { lt: 5 } },
      data: { emailOtpAttempts: { increment: 1 } },
    });
    if (attempt.count === 1) {
      const latest = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { emailOtpAttempts: true } });
      if ((latest?.emailOtpAttempts ?? 0) >= 5) {
        await prisma.user.updateMany({ where: { id: sessionUser.id, emailOtpHash: user.emailOtpHash }, data: { emailOtpHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0 } });
      }
    }
    return NextResponse.json({ error: "The email verification code is invalid or expired" }, { status: 400 });
  }

  // The email on the account never changes — verification only flips the flag.
  const claimed = await prisma.user.updateMany({
    where: { id: sessionUser.id, emailOtpHash: user.emailOtpHash, emailOtpExpiresAt: { gt: now }, emailOtpAttempts: { lt: 5 } },
    data: { emailVerified: true, emailOtpHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0, pendingEmail: null },
  });
  if (claimed.count !== 1) return NextResponse.json({ error: "The email verification code is invalid or expired" }, { status: 400 });
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id }, select: { email: true, emailVerified: true } });
  return NextResponse.json(updated);
}
