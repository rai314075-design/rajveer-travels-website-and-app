import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { confirmRazorpayPayment, PaymentConfirmationError, recordRazorpayFailure } from "@/lib/bookingPayment";
import { createRazorpayRefund, fetchRazorpayOrderPayments } from "@/lib/razorpay";
import { invalidateSeatCache } from "@/lib/redis";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await prisma.payment.findMany({
    where: { status: { in: ["CREATED", "FAILED"] }, razorpayOrderId: { not: null }, NOT: { razorpayOrderId: { startsWith: "pending:" } } },
    take: 100,
    orderBy: { createdAt: "asc" },
    include: { booking: { include: { seatReservations: true } } },
  });
  let settled = 0;
  let refunded = 0;
  let checked = 0;
  for (const row of rows) {
    if (!row.razorpayOrderId) continue;
    checked++;
    try {
      const result = await fetchRazorpayOrderPayments(row.razorpayOrderId);
      const captured = result.items.find((payment) => payment.status === "captured");
      if (captured) {
        const holdIsLive = row.booking.status === "PENDING" && row.booking.seatReservations.length > 0 && row.booking.seatReservations.every((hold) => hold.bookingId === row.bookingId && hold.lockedByUserId === row.booking.userId && hold.lockedUntil && hold.lockedUntil > new Date());
        if (holdIsLive) {
          await confirmRazorpayPayment({ orderId: row.razorpayOrderId, paymentId: captured.id, amountPaise: captured.amount });
          await invalidateSeatCache(row.booking.tripId);
          settled++;
        } else {
          const current = await prisma.payment.findUnique({ where: { id: row.id } });
          if (current?.status !== "REFUND_PENDING" && current?.status !== "REFUNDED") {
            const refund = await createRazorpayRefund({
              paymentId: captured.id,
              amount: captured.amount,
              idempotencyKey: `seat-expired-${row.id}`,
              notes: { bookingId: row.bookingId, reason: "Seat hold expired before payment confirmation" },
            });
            await prisma.$transaction(async (tx) => {
              await tx.payment.update({ where: { id: row.id }, data: { status: "REFUND_PENDING", razorpayPaymentId: captured.id, razorpayRefundId: refund.id, failureCode: "SEAT_HOLD_EXPIRED" } });
              await tx.bookingAuditLog.create({ data: { bookingId: row.bookingId, action: "EXPIRED_HOLD_PAYMENT_REFUNDED", metadata: { paymentId: captured.id, refundId: refund.id, amountPaise: captured.amount } } });
            }, { isolationLevel: "Serializable" });
            refunded++;
          }
        }
      } else {
        const failed = result.items.find((payment) => payment.status === "failed");
        if (failed) await recordRazorpayFailure({ orderId: row.razorpayOrderId, code: "PAYMENT_FAILED", description: `Razorpay payment ${failed.id} failed` });
      }
    } catch (error) {
      if (!(error instanceof PaymentConfirmationError)) logRedactedError("Payment reconciliation failed", error);
    }
  }
  return NextResponse.json({ success: true, checked, settled, refundInitiated: refunded });
}
