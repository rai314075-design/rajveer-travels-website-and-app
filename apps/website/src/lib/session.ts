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
}

export async function getCustomSession(): Promise<SessionUser | null> {
  const authHeader = headers().get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const userId = verifyMobileToken(token);
    const auth0Payload = userId ? null : await verifyAuth0AccessToken(token);
    const auth0Id = typeof auth0Payload?.sub === "string" ? auth0Payload.sub : null;
    if (!userId && !auth0Id) return null;
    let user = userId
      ? await prisma.user.findUnique({
          where: { id: userId },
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
    return user && user.isActive !== false && (!user.bannedUntil || user.bannedUntil <= new Date()) ? user : null;
  }
  // 1Ã¯Â¸ÂÃ¢Æ’Â£ Try our custom session cookie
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

  // 2Ã¯Â¸ÂÃ¢Æ’Â£ Fallback to Auth0 session
  return null;
}
