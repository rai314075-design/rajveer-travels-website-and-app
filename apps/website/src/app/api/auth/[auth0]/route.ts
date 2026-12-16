import { handleAuth, handleCallback, handleLogin, handleLogout } from "@auth0/nextjs-auth0";
import { prisma } from "@/lib/prisma";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedMobileAuthRedirect, isAllowedMobileLogoutRedirect } from "@/lib/mobileAuthRedirect";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { safeReturnTo } from "@/lib/safeReturnTo";
import { authLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";
import { clearWebSessionCookies, createWebSession, revokeWebSession, setWebSessionCookie, WEB_SESSION_COOKIE } from "@/lib/webSession";
export const dynamic = "force-dynamic";

function getWebsiteLogoutUrl(req: NextRequest): string {
  // AUTH0_BASE_URL is the website origin configured for the Auth0 SDK. Keeping
  // logout tied to it prevents Auth0 from returning the browser to an Expo URL
  // that may also be present in the tenant's Allowed Logout URLs.
  const configuredBaseUrl = process.env.AUTH0_BASE_URL;
  if (configuredBaseUrl) {
    try {
      const configuredUrl = new URL(configuredBaseUrl);
      if (configuredUrl.protocol === "http:" || configuredUrl.protocol === "https:") {
        return new URL("/", configuredUrl).toString();
      }
    } catch {
      console.error("AUTH0_BASE_URL must be an absolute website URL");
    }
  }

  return new URL("/", getRequestOrigin(req)).toString();
}


// Keep the existing website Google sign-in behavior: create or update the
// local account directly from the Auth0 social profile.
export const GET = handleAuth({
  callback: async (req: NextRequest, ctx: any) => {
    if (process.env.NODE_ENV !== "production") {
      console.info("[AUTH] Auth0 callback request received", { path: req.nextUrl.pathname });
    }
    let authenticatedUserId: string | null = null;
    const response = await handleCallback(req, ctx, {
      // Use the authority that received the callback, so mobile development can
      // use the developer machine's LAN host as well as localhost.
      redirectUri: new URL("/api/auth/callback", getRequestOrigin(req)).toString(),
      afterCallback: async (_req: NextRequest, session: any) => {
        if (session?.user) {
          const email = (session.user.email ?? `${session.user.sub.replace(/[^a-zA-Z0-9]/g, "_")}@phone.local`).toLowerCase();
          const phone = session.user.phone_number ?? null;
          if (session.user.email_verified === true && session.user.email) {
            const existingEmailAccount = await prisma.user.findUnique({
              where: { email },
              select: { id: true, auth0Id: true },
            });
            if (existingEmailAccount && !existingEmailAccount.auth0Id) {
              await prisma.user.update({
                where: { id: existingEmailAccount.id },
                data: {
                  auth0Id: session.user.sub,
                  emailVerified: true,
                  ...(phone ? { phone, phoneVerified: session.user.phone_number_verified === true } : {}),
                },
              });
              authenticatedUserId = existingEmailAccount.id;
              return session;
            }
          }
          const user = await prisma.user.upsert({
            where: { auth0Id: session.user.sub },
            update: {
              name: session.user.name ?? "Traveler",
              ...(phone ? { phone, phoneVerified: session.user.phone_number_verified === true } : {}),
              ...(session.user.email_verified === true ? { emailVerified: true } : {}),
            },
            create: {
              auth0Id: session.user.sub,
              name: session.user.name ?? "Traveler",
              email,
              phone,
              phoneVerified: session.user.phone_number_verified === true,
              emailVerified: session.user.email_verified === true,
              role: "USER",
            },
          });
          authenticatedUserId = user.id;
        }
        return session;
      },
    });
    if (authenticatedUserId) {
      const token = await createWebSession(authenticatedUserId, req.headers.get("user-agent"));
      setWebSessionCookie(response as NextResponse, token);
    }
    return response;
  },
  login: async (req: NextRequest, ctx: any) => {
    const rate = await authLimiter.limit();
    if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
    const method = req.nextUrl.searchParams.get("method");
    const appReturnUri = req.nextUrl.searchParams.get("appReturnUri") ?? req.nextUrl.searchParams.get("redirectUri");
    const mobileGoogle = method === "google" && req.nextUrl.searchParams.get("client") === "mobile";
    const mobilePlatform = req.nextUrl.searchParams.get("platform");
    const mobileCallback = mobileGoogle
      ? new URL("/api/auth/callback", getRequestOrigin(req)).toString()
      : undefined;
    if (process.env.NODE_ENV !== "production") {
      console.info("[AUTH] Login started", {
        method: method ?? "default",
        client: mobileGoogle ? "mobile" : "web",
        ...(mobileGoogle ? { platform: mobilePlatform ?? "unknown" } : {}),
        ...(mobileGoogle ? {
          auth0Callback: mobileCallback,
          appReturn: appReturnUri?.startsWith("exp://") ? "expo-go" : "installed-app",
        } : {}),
      });
    }
    if (mobileGoogle && (!appReturnUri || !isAllowedMobileAuthRedirect(appReturnUri))) {
      return NextResponse.json({ error: "Invalid mobile sign-in callback." }, { status: 400 });
    }
    const mobileReturnTo = mobileGoogle
      ? `/api/mobile/auth/complete?appReturnUri=${encodeURIComponent(appReturnUri!)}${mobilePlatform === "android" ? "&platform=android" : ""}`
      : null;
    const returnTo = mobileReturnTo ?? safeReturnTo(req.nextUrl.searchParams.get("returnTo"));
    const connection = method === "google"
      ? process.env.AUTH0_GOOGLE_CONNECTION || "google-oauth2"
      : method === "phone"
        ? process.env.AUTH0_PHONE_CONNECTION
        : undefined;
    const response = await handleLogin(req, ctx, {
      returnTo,
      authorizationParams: {
        ...(mobileCallback ? { redirect_uri: mobileCallback } : {}),
        ...(connection ? { connection } : {}),
      },
    });
    Object.entries(rate.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  },
  logout: async (req: NextRequest, ctx: any) => {
    const mobileLogout = req.nextUrl.searchParams.get("client") === "mobile";
    const appReturnUri = req.nextUrl.searchParams.get("appReturnUri");
    if (mobileLogout && (!appReturnUri || !isAllowedMobileLogoutRedirect(appReturnUri))) {
      return NextResponse.json({ error: "Invalid mobile logout callback." }, { status: 400 });
    }
    await revokeWebSession(req.cookies.get(WEB_SESSION_COOKIE)?.value);
    const response = await handleLogout(req, ctx, {
      // The website's post-logout destination remains unchanged. Mobile only
      // differs in returning to its validated app deep link after Auth0 logout.
      returnTo: mobileLogout ? appReturnUri! : getWebsiteLogoutUrl(req),
    }) as NextResponse;
    clearWebSessionCookies(response);
    return response;
  },
  // Auth0 authorization codes and the transaction (state) cookie are single-use.
  // Replaying a callback — browser refresh/back, double submit, a prefetched
  // link — can fail with `invalid_grant` or a missing state cookie. Avoid sending
  // the visitor into a login-page loop for these stale callback requests.
  onError: (req: NextRequest, error: any) => {
    const cause = error?.cause;
    const isReplay =
      cause?.error === "invalid_grant" ||
      cause?.errorDescription === "Invalid authorization code" ||
      cause?.name === "MissingStateCookieError" ||
      cause?.name === "MalformedStateCookieError" ||
      /invalid_grant|Invalid authorization code|Missing state cookie/i.test(error?.message || "");

    if (isReplay) {
      console.warn("Auth0 callback replayed — redirecting to home");
      return NextResponse.redirect(new URL("/", req.url));
    }

    logRedactedError("Auth0 request failed", error);
    return NextResponse.json({ error: "Authentication failed" }, { status: error?.status || 500 });
  },
});
