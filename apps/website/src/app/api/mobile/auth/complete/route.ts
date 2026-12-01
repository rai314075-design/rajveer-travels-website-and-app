import { createHash, randomBytes } from "node:crypto";
import { getSession } from "@auth0/nextjs-auth0";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedMobileAuthRedirect } from "@/lib/mobileAuthRedirect";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Return a short lived, one-time code after the Auth0 browser session completes. */
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV !== "production") {
    console.info("[AUTH] Mobile completion endpoint reached");
  }
  const appReturnUri = request.nextUrl.searchParams.get("appReturnUri") ?? request.nextUrl.searchParams.get("redirectUri");
  if (!appReturnUri || !isAllowedMobileAuthRedirect(appReturnUri)) {
    return NextResponse.json({ error: "Invalid mobile sign-in callback." }, { status: 400 });
  }

  const session = await getSession();
  const auth0Id = session?.user?.sub;
  if (!auth0Id) {
    return NextResponse.json({ error: "Please sign in with Google again." }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { auth0Id },
    select: { id: true, bannedUntil: true },
  });
  if (!user || (user.bannedUntil && user.bannedUntil > new Date())) {
    return NextResponse.json({ error: "This account cannot sign in right now." }, { status: 403 });
  }

  const now = new Date();
  await prisma.mobileAuthCode.deleteMany({ where: { expiresAt: { lte: now } } });
  const code = randomBytes(32).toString("base64url");
  const codeHash = createHash("sha256").update(code).digest("hex");
  await prisma.mobileAuthCode.create({
    data: { codeHash, userId: user.id, expiresAt: new Date(now.getTime() + 5 * 60 * 1000) },
  });
  if (process.env.NODE_ENV !== "production") {
    console.info("[AUTH] One-time mobile code generated", { expiresInSeconds: 300 });
  }

  const callback = new URL(appReturnUri);
  callback.searchParams.set("code", code);
  if (process.env.NODE_ENV !== "production") {
    console.info("[AUTH] Final mobile redirect generated", {
      destination: `${callback.protocol}//${callback.host}${callback.pathname}?code=[REDACTED]`,
      delivery: "redirect-uri",
      hasCode: callback.searchParams.has("code"),
    });
  }

  const response = NextResponse.redirect(callback, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
