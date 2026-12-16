import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/requireAdmin";
import { hasAllowedMutationOrigin } from "@/lib/mutationOrigin";
import { isValidRecordId } from "@/lib/recordId";
import { loadTodaysPassengers, passengerQuerySchema } from "@/lib/todaysPassengers";
import { passengerAdminListLimiter, RateLimiter } from "@/lib/rate-limiter";
import { prisma } from "@/lib/prisma";
import { logRedactedError } from "@rajveer/shared";

const schema = z.object({
  bookingId: z.string().trim().refine(isValidRecordId),
  seatNumber: z.string().trim().min(1).max(20),
}).strict();

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  const auth = await requireAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });
  if (auth.user.role !== "ADMIN") return NextResponse.json({ error: "Operator admin access required." }, { status: 403 });
  const limit = await passengerAdminListLimiter.limit(auth.user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid passenger reveal request." }, { status: 400 });
  try {
    const query = passengerQuerySchema.parse({ page: 1, pageSize: 1 });
    const result = await loadTodaysPassengers({ actor: { id: auth.user.id, role: auth.user.role }, query, allRows: true });
    const row = result.rows.find((item) => item.bookingId === parsed.data.bookingId && item.seatNumber === parsed.data.seatNumber);
    if (!row) return NextResponse.json({ error: "Passenger not found." }, { status: 404 });
    await prisma.auditLog.create({ data: {
      actorId: auth.user.id,
      action: "TODAYS_PASSENGER_PHONE_REVEALED",
      targetId: row.bookingId,
      after: { seatNumber: row.seatNumber, revealedAt: new Date().toISOString(), ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") },
    } });
    return NextResponse.json({ phone: row.phone }, { headers: { "Cache-Control": "no-store", ...limit.headers } });
  } catch (error) {
    logRedactedError("Could not reveal passenger phone", error);
    return NextResponse.json({ error: "Could not reveal passenger phone." }, { status: 500 });
  }
}
