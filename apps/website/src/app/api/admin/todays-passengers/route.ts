import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/requireAdmin";
import { auditPassengerListLoad, currentIstDate, getPassengerFilterOptions, loadTodaysPassengers, maskPassengerPhone, passengerQuerySchema } from "@/lib/todaysPassengers";
import { passengerAdminListLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });
  if (auth.user.role !== "ADMIN") return NextResponse.json({ error: "Operator admin access required." }, { status: 403 });
  const limit = await passengerAdminListLimiter.limit(auth.user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const parsed = passengerQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.date && parsed.data.date !== currentIstDate()) return NextResponse.json({ error: "Only today's passenger list is available." }, { status: 400 });
  try {
    const actor = { id: auth.user.id, role: auth.user.role };
    const [result, filters] = await Promise.all([loadTodaysPassengers({ actor, query: parsed.data }), getPassengerFilterOptions(actor)]);
    await auditPassengerListLoad({ request, actor, date: parsed.data.date ?? currentIstDate(), scope: parsed.data });
    return NextResponse.json({ ...result, rows: result.rows.map((row) => ({ ...row, phone: maskPassengerPhone(row.phone), email: null })), filters }, { headers: { "Cache-Control": "private, no-store", ...limit.headers } });
  } catch (error) {
    logRedactedError("Could not load admin passenger list", error);
    return NextResponse.json({ error: "Could not load passengers." }, { status: 500 });
  }
}
