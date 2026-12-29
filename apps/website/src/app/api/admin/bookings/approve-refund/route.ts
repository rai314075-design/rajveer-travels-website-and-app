import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedBookingWhere } from "@/lib/ownership";
import { PATCH as processSupportAction } from "../../support/route";
import { cancellationApprovalLimiter, RateLimiter } from "@/lib/rate-limiter";

export async function POST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const rate = await cancellationApprovalLimiter.limit(guard.user.id);
  if (!rate.success) return RateLimiter.createRateLimitResponse(rate);
  const parsed = z.object({ bookingId: z.string().min(1), verificationNote: z.string().trim().max(300).optional() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid cancellation approval", code: "INVALID_REQUEST" }, { status: 400 });
  const refund = await prisma.refundRequest.findFirst({ where: { bookingId: parsed.data.bookingId, booking: ownedBookingWhere(guard.user) }, select: { id: true } });
  if (!refund) return NextResponse.json({ error: "Cancellation request not found", code: "NOT_FOUND" }, { status: 404 });
  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.delete("content-length");
  const forwarded = new NextRequest(request.url, { method: "PATCH", headers: forwardedHeaders, body: JSON.stringify({ type: "REFUND", id: refund.id, action: "PAY", verificationNote: parsed.data.verificationNote }) });
  return processSupportAction(forwarded);
}
