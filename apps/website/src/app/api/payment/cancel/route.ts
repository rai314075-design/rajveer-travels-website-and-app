import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { recordRazorpayFailure } from "@/lib/bookingPayment";
import { paymentCancelIpLimiter, paymentCancelLimiter } from "@/lib/rate-limiter";
import { enforceUserAndIpRateLimits } from "@/lib/otpRateLimit";
import { logRedactedError } from "@rajveer/shared";

const cancelSchema = z.object({
  bookingId: z.string().trim().min(1).max(100),
});

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getCustomSession();
  if (!session) return NextResponse.json({ error: "Log in to cancel payment" }, { status: 401 });
  const limited = await enforceUserAndIpRateLimits(session.id, paymentCancelLimiter, paymentCancelIpLimiter);
  if (limited) return limited;

  const parsed = cancelSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const payment = await prisma.payment.findUnique({
    where: { bookingId: parsed.data.bookingId },
    include: { booking: { select: { userId: true, status: true, paymentStatus: true } } },
  });
  if (!payment || payment.booking.userId !== session.id) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }
  if (payment.status === "FAILED" && payment.booking.status === "FAILED") {
    return NextResponse.json({ success: true, status: "FAILED" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (payment.status !== "CREATED" || payment.booking.status !== "PENDING" || payment.booking.paymentStatus !== "UNPAID") {
    return NextResponse.json({ error: "Payment can no longer be cancelled" }, { status: 409 });
  }
  if (!payment.razorpayOrderId || payment.razorpayOrderId.startsWith("pending:")) {
    return NextResponse.json({ error: "Payment order is not ready to cancel" }, { status: 409 });
  }

  try {
    await recordRazorpayFailure({
      orderId: payment.razorpayOrderId,
      code: "CHECKOUT_CANCELLED",
      description: "The customer cancelled the payment checkout.",
    });
    const state = await prisma.booking.findUnique({
      where: { id: parsed.data.bookingId },
      select: { status: true, paymentStatus: true },
    });
    if (!state) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    if (state.paymentStatus === "PAID") {
      return NextResponse.json({ error: "Payment was already confirmed. Check My Bookings for your ticket." }, { status: 409 });
    }
    return NextResponse.json({ success: true, status: state.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logRedactedError("Unable to cancel pending payment", error);
    return NextResponse.json({ error: "Unable to cancel payment. The seat hold will expire automatically." }, { status: 500 });
  }
}
