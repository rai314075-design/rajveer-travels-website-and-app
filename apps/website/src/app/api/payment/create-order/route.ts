import { NextRequest, NextResponse } from "next/server";
import { CreateBookingOrderRequestSchema } from "@rajveer/shared";
import { getCustomSession } from "@/lib/session";
import { paymentLimiter, paymentUserHourlyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isAllowedPaymentReturnUri } from "@/lib/paymentCheckoutToken";
import { getRequestOrigin } from "@/lib/requestOrigin";
import { createBookingPaymentOrder, BookingPaymentOrderError } from "@/lib/createBookingPaymentOrder";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to start payment" }, { status: 401 });
  const idempotencyKey = req.headers.get("Idempotency-Key")?.trim();
  const parsed = CreateBookingOrderRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "bookingId and a valid Idempotency-Key header are required." }, { status: 400 });
  }
  const { bookingId, returnUri } = parsed.data;
  if (returnUri && !isAllowedPaymentReturnUri(returnUri)) {
    return NextResponse.json({ error: "Invalid payment return URI" }, { status: 400 });
  }
  const [limit, userLimit] = await Promise.all([
    paymentLimiter.limit(bookingId),
    paymentUserHourlyLimiter.limit(session.id),
  ]);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  if (!userLimit.success) return RateLimiter.createRateLimitResponse(userLimit);

  try {
    const order = await createBookingPaymentOrder({
      bookingId,
      userId: session.id,
      idempotencyKey,
      origin: getRequestOrigin(req),
      returnUri,
    });
    const response = NextResponse.json(order, { headers: { "Cache-Control": "no-store" } });
    Object.entries(limit.headers).forEach(([key, value]) => response.headers.set(key, value));
    Object.entries(userLimit.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    if (error instanceof BookingPaymentOrderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logRedactedError("Unable to create Razorpay order", error);
    return NextResponse.json({ error: "Unable to start payment. Your seat hold remains active until it expires." }, { status: 502 });
  }
}
