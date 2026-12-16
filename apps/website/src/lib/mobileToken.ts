import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { getLegacyTokenSecret, getRequiredSecret, isLegacyTokenAcceptanceEnabled } from "@/lib/secrets";

const ISSUER = "rajveer-travels-api";
const AUDIENCE = "rajveer-travels-mobile";

// Signed session token for the mobile app, sent as "Authorization: Bearer <token>".
// Mobile bearer tokens have a dedicated signing key.
const secret = () => getRequiredSecret("MOBILE_TOKEN_SECRET");

export function signMobileToken(userId: string, role: Role): string {
  return jwt.sign({ sub: userId, typ: "mobile", role }, secret(), {
    algorithm: "HS256",
    expiresIn: "30d",
    issuer: ISSUER,
    audience: AUDIENCE,
    header: { alg: "HS256", typ: "JWT" },
  });
}

/** Returns the user id if the token is valid and unexpired, otherwise null. */
export function verifyMobileToken(token: string): string | null {
  const current = verifyWithSecret(token, secret(), true);
  if (current) return current;

  if (!isLegacyTokenAcceptanceEnabled()) return null;
  const legacySecret = getLegacyTokenSecret("LEGACY_MOBILE_TOKEN_SECRET");
  return legacySecret ? verifyWithSecret(token, legacySecret, false) : null;
}

function verifyWithSecret(token: string, signingSecret: string, requireIssuerAndAudience: boolean): string | null {
  try {
    const result = jwt.verify(token, signingSecret, {
      algorithms: ["HS256"],
      complete: true,
      ...(requireIssuerAndAudience ? { issuer: ISSUER, audience: AUDIENCE } : {}),
    });
    const payload = result.payload;
    if (result.header.typ !== "JWT" || typeof payload !== "object" || payload === null ||
      payload.typ !== "mobile" || typeof payload.sub !== "string" || typeof payload.exp !== "number") {
      return null;
    }
    if (!requireIssuerAndAudience && (payload.iss !== undefined || payload.aud !== undefined || typeof payload.iat !== "number")) {
      return null;
    }
    return payload.sub;
  } catch {
    return null;
  }
}
