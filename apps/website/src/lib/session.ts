import { cookies, headers } from "next/headers";
import { verifyMobileToken } from "@/lib/mobileToken";
import { prisma } from "@/lib/prisma";
import { fetchAuth0UserInfo, verifyAuth0AccessToken } from "@/lib/auth0AccessToken";
import { findAuth0UserBySub, resolveAuth0User } from "@/lib/auth0User";
import { getWebSessionUser, WEB_SESSION_COOKIE } from "@/lib/webSession";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  language?: string;
  role?: string;
  isActive?: boolean;
  bannedUntil?: Date | null;
  mobileSessionId?: string | null;
}

export async function getCustomSession(): Promise<SessionUser | null> {
  const authHeader = (await headers()).get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const verifiedMobile = await verifyMobileToken(token);
    const auth0Payload = verifiedMobile ? null : await verifyAuth0AccessToken(token);
    const auth0Id = typeof auth0Payload?.sub === "string" ? auth0Payload.sub : null;
    if (!verifiedMobile && !auth0Id) return null;

    if (verifiedMobile?.sessionId) {
      const mobileSession = await prisma.webSession.findFirst({
        where: {
          id: verifiedMobile.sessionId,
          userId: verifiedMobile.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!mobileSession) return null;
    }

    let user = verifiedMobile
      ? await prisma.user.findUnique({
          where: { id: verifiedMobile.userId },
          select: { id: true, name: true, email: true, phone: true, phoneVerified: true, emailVerified: true, language: true, role: true, isActive: true, bannedUntil: true },
        })
      : await findAuth0UserBySub(auth0Id!);
    if (user && auth0Payload && auth0Id && !user.emailVerified) {
      const claims = auth0Payload.email_verified === true
        ? auth0Payload
        : await fetchAuth0UserInfo(token);
      if (claims?.sub === auth0Id && claims.email_verified === true) {
        user = await resolveAuth0User({ ...auth0Payload, ...claims, sub: auth0Id });
      }
    }
    if (!user && auth0Payload && auth0Id) {
      const userInfo = await fetchAuth0UserInfo(token);
      if (userInfo?.sub === auth0Id) {
        user = await resolveAuth0User({ ...auth0Payload, ...userInfo, sub: auth0Id });
      } else if (typeof auth0Payload.email === "string") {
        user = await resolveAuth0User(auth0Payload);
      }
    }
    if (!user || user.isActive === false || (user.bannedUntil && user.bannedUntil > new Date())) return null;
    return verifiedMobile?.sessionId ? { ...user, mobileSessionId: verifiedMobile.sessionId } : user;
  }

  // Try the database-backed web session cookie.
  const cookieStore = await cookies();
  const token = cookieStore.get(WEB_SESSION_COOKIE)?.value;
  if (token) {
    try {
      const user = await getWebSessionUser(token);
      if (user) return user;
    } catch {
      // Invalid, revoked or expired sessions are treated as signed out.
    }
  }

  return null;
}
