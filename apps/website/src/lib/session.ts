import { cookies, headers } from "next/headers";
import { verifyMobileToken } from "@/lib/mobileToken";
import { prisma } from "@/lib/prisma";
import { getSession } from "@auth0/nextjs-auth0";
import { fetchAuth0UserInfo, verifyAuth0AccessToken } from "@/lib/auth0AccessToken";
import { findAuth0UserBySub, resolveAuth0User } from "@/lib/auth0User";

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
  const token = cookieStore.get("session_token")?.value;
  if (token) {
    try {
      const decoded = Buffer.from(token, "base64").toString("utf-8");
      const [userId] = decoded.split(":");
      if (userId) {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, email: true, phone: true, phoneVerified: true, emailVerified: true, language: true, role: true, isActive: true, bannedUntil: true },
        });
        if (user && user.isActive !== false && (!user.bannedUntil || user.bannedUntil <= new Date())) return user;
      }
    } catch {
      // ignore malformed token
    }
  }

  // 2Ã¯Â¸ÂÃ¢Æ’Â£ Fallback to Auth0 session
  try {
    const auth0Session = await getSession();
    if (auth0Session?.user?.sub) {
      const user = await findAuth0UserBySub(auth0Session.user.sub);
      if (user && user.isActive !== false && (!user.bannedUntil || user.bannedUntil <= new Date())) return user;
    }
  } catch {
    // Auth0 not configured or error
  }

  return null;
}
