import { createHash, randomBytes } from "node:crypto";
import type { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const WEB_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const WEB_SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-rt_session" : "rt_session";
export const LEGACY_SESSION_COOKIE = "session_token";

const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export async function createWebSession(userId: string, userAgent: string | null): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.webSession.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      deviceInfo: userAgent?.slice(0, 512) ?? null,
      expiresAt: new Date(Date.now() + WEB_SESSION_TTL_SECONDS * 1000),
    },
  });
  return token;
}

export async function getWebSessionUser(token: string) {
  const session = await prisma.webSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      userId: true,
      expiresAt: true,
      revokedAt: true,
      user: { select: { id: true, name: true, email: true, phone: true, phoneVerified: true, emailVerified: true, language: true, role: true, isActive: true, bannedUntil: true } },
    },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  const { user } = session;
  if (!user.isActive || (user.bannedUntil && user.bannedUntil > new Date())) return null;
  return user;
}

export async function revokeWebSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await prisma.webSession.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllWebSessions(userId: string): Promise<void> {
  await prisma.webSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export function setWebSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(WEB_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: WEB_SESSION_TTL_SECONDS,
    path: "/",
  });
  response.cookies.set(LEGACY_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export function clearWebSessionCookies(response: NextResponse): void {
  for (const name of [WEB_SESSION_COOKIE, LEGACY_SESSION_COOKIE, "rt_session"]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
  }
}
