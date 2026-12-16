import { randomInt, createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { emailOtpSendIpLimiter, emailOtpSendUserLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
export const dynamic = "force-dynamic";


export async function POST() {
  const sessionUser = await getCustomSession();
  if (!sessionUser) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const limited = await enforceUserAndIpRateLimits(sessionUser.id, emailOtpSendUserLimiter, emailOtpSendIpLimiter);
  if (limited) return limited;

  // The email is fixed at registration, so the verification code always goes
  // to the address already on the account.
  const email = sessionUser.email.toLowerCase();
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return NextResponse.json({ error: "Email verification is not configured" }, { status: 503 });

  const code = randomInt(100000, 1000000).toString();
  const codeHash = createHash("sha256").update(code).digest("hex");
  const now = new Date();
  const updated = await prisma.user.updateMany({
    where: { id: sessionUser.id, OR: [{ emailOtpSentAt: null }, { emailOtpSentAt: { lte: new Date(now.getTime() - 60_000) } }] },
    data: { emailOtpHash: codeHash, emailOtpExpiresAt: new Date(now.getTime() + 10 * 60 * 1000), emailOtpSentAt: now, emailOtpAttempts: 0 },
  });
  if (updated.count !== 1) return NextResponse.json({ error: "Please wait a minute before requesting another code" }, { status: 429 });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "Your Rajveer Travels verification code", text: `Your verification code is ${code}. It expires in 10 minutes.` }),
  });
  if (!response.ok) {
    await prisma.user.updateMany({ where: { id: sessionUser.id, emailOtpHash: codeHash }, data: { emailOtpHash: null, emailOtpExpiresAt: null } });
    return NextResponse.json({ error: "Could not send email verification code" }, { status: 502 });
  }
  return NextResponse.json({ sent: true, email });
}
