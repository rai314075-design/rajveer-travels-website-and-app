import { NextRequest, NextResponse } from "next/server";
import { getCustomSession } from "@/lib/session";
import { clearWebSessionCookies, revokeAllWebSessions } from "@/lib/webSession";

export async function POST(_request: NextRequest) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  await revokeAllWebSessions(user.id);
  const response = NextResponse.json({ ok: true });
  clearWebSessionCookies(response);
  return response;
}
