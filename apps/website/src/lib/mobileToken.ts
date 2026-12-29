import { createHash, randomBytes } from "node:crypto";
import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getLegacyTokenSecret, getRequiredSecret, isLegacyTokenAcceptanceEnabled } from "@/lib/secrets";

const ISSUER = "rajveer-travels-api";
const AUDIENCE = "rajveer-travels-mobile";
export const MOBILE_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export type VerifiedMobileToken = {
  userId: string;
  sessionId: string | null;
};

// Signed session token for the mobile app, sent as "Authorization: Bearer <token>".
// Mobile bearer tokens have a dedicated signing key and are backed by WebSession for revocation.
const secretKey = () => new TextEncoder().encode(getRequiredSecret("MOBILE_TOKEN_SECRET"));
const hashOpaque = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

export async function signMobileToken(userId: string, role: Role, sessionId?: string | null): Promise<string> {
  return new SignJWT({
    typ: "mobile",
    role,
    ...(sessionId ? { sid: sessionId } : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${MOBILE_SESSION_TTL_SECONDS}s`)
    .sign(secretKey());
}

/** Create a revocable WebSession record and issue a mobile bearer JWT bound to it. */
export async function createMobileSession(userId: string, userAgent: string | null, role: Role): Promise<string> {
  const opaqueId = randomBytes(32).toString("base64url");
  const session = await prisma.webSession.create({
    data: {
      tokenHash: hashOpaque(`mobile:${opaqueId}`),
      userId,
      deviceInfo: (userAgent ?? "mobile-app").slice(0, 512),
      expiresAt: new Date(Date.now() + MOBILE_SESSION_TTL_SECONDS * 1000),
    },
    select: { id: true },
  });
  return signMobileToken(userId, role, session.id);
}

/** Revoke a single mobile session ID if present. */
export async function revokeMobileSession(sessionId: string | null | undefined): Promise<void> {
  if (!sessionId) return;
  await prisma.webSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Returns the verified user and optional session ID if valid and unexpired, otherwise null. */
export async function verifyMobileToken(token: string): Promise<VerifiedMobileToken | null> {
  const current = await verifyWithSecret(token, getRequiredSecret("MOBILE_TOKEN_SECRET"), true);
  if (current) return current;

  if (!isLegacyTokenAcceptanceEnabled()) return null;
  const legacySecret = getLegacyTokenSecret("LEGACY_MOBILE_TOKEN_SECRET");
  return legacySecret ? verifyWithSecret(token, legacySecret, false) : null;
}

async function verifyWithSecret(
  token: string,
  signingSecret: string,
  requireIssuerAndAudience: boolean,
): Promise<VerifiedMobileToken | null> {
  try {
    const result = await jwtVerify(token, new TextEncoder().encode(signingSecret), {
      algorithms: ["HS256"],
      ...(requireIssuerAndAudience ? { issuer: ISSUER, audience: AUDIENCE } : {}),
    });
    const payload: JWTPayload = result.payload;
    if (
      result.protectedHeader.typ !== "JWT" ||
      payload.typ !== "mobile" ||
      typeof payload.sub !== "string" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    if (!requireIssuerAndAudience && (payload.iss !== undefined || payload.aud !== undefined || typeof payload.iat !== "number")) {
      return null;
    }
    const sessionId = typeof payload.sid === "string" && payload.sid.length > 0 ? payload.sid : null;
    return { userId: payload.sub, sessionId };
  } catch {
    return null;
  }
}
