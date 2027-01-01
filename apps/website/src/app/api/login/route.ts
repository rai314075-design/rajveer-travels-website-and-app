import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { formatDate } from "@/lib/formatDate";
import { z } from "zod";
import { createMobileSession } from "@/lib/mobileToken";
import { authLimiter, authUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getHomeRouteForRole } from "@/lib/homeRoute";
import { createWebSession, setWebSessionCookie } from "@/lib/webSession";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Precomputed dummy hash so missing-user logins spend comparable time in bcrypt.
const DUMMY_PASSWORD_HASH = "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

export async function POST(req: NextRequest) {
  const isJson = req.headers.get("content-type")?.includes("application/json") ?? false;
  const rawBody = isJson
    ? await req.json().catch(() => null)
    : Object.fromEntries((await req.formData().catch(() => new FormData())).entries());
  const parsed = loginSchema.safeParse(rawBody);

  if (!parsed.success) {
    if (!isJson) return NextResponse.redirect(new URL("/login?error=missing_fields", req.url));
    return NextResponse.json({ error: "Valid email and password are required." }, { status: 400 });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  const [rateResult, userRate] = await Promise.all([
    authLimiter.limit(),
    authUserHourlyLimiter.limit(normalizedEmail),
  ]);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);
  if (!userRate.success) return RateLimiter.createRateLimitResponse(userRate);

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  const valid = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH);
  if (!user || !user.password || !valid) {
    if (!isJson) return NextResponse.redirect(new URL("/login?error=invalid_credentials", req.url));
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }
  if (!user.isActive) {
    return isJson ? NextResponse.json({ error: "This account is inactive." }, { status: 403 }) : NextResponse.redirect(new URL("/login?error=account_inactive", req.url));
  }
  if (user.bannedUntil && user.bannedUntil > new Date()) {
    return isJson ? NextResponse.json({ error: `Your account is suspended until ${formatDate(user.bannedUntil)}.` }, { status: 403 }) : NextResponse.redirect(new URL("/login?error=account_suspended", req.url));
  }

  const role = user.role;

  const isWebsiteJsonLogin = req.headers.get("x-auth-client") === "website";
  const mobileToken = isJson && !isWebsiteJsonLogin
    ? await createMobileSession(user.id, req.headers.get("user-agent"), role)
    : null;
  const response = isJson
    ? NextResponse.json(isWebsiteJsonLogin
      ? { user: { id: user.id, name: user.name, email: user.email, role } }
      : { token: mobileToken, user: { id: user.id, name: user.name, email: user.email, role } })
    : NextResponse.redirect(new URL(getHomeRouteForRole(role), req.url));
  if (!isJson || isWebsiteJsonLogin) {
    const sessionToken = await createWebSession(user.id, req.headers.get("user-agent"));
    setWebSessionCookie(response, sessionToken);
  }
  Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
  Object.entries(userRate.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
