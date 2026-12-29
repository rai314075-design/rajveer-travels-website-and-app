import { NextRequest, NextResponse } from "next/server";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { revokeMobileSession, verifyMobileToken } from "@/lib/mobileToken";
import { clearWebSessionCookies, revokeWebSession, WEB_SESSION_COOKIE } from "@/lib/webSession";

export async function POST(req: NextRequest) {
  await revokeWebSession(req.cookies.get(WEB_SESSION_COOKIE)?.value);
  const authHeader = req.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const verified = await verifyMobileToken(authHeader.slice(7).trim());
    await revokeMobileSession(verified?.sessionId);
  }
  // Clear the app's email/password session, then let Auth0's own handler clear
  // its session and perform the identity-provider logout.
  const response = NextResponse.redirect(new URL("/api/auth/logout", getRequestOrigin(req)), 303);
  clearWebSessionCookies(response);
  return response;
}
