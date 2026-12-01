import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyRazorpayWebhookSignature } from "@/lib/razorpay";
import { confirmRazorpayPayment, PaymentConfirmationError, recordRazorpayFailure } from "@/lib/bookingPayment";
import { invalidateSeatCache } from "@/lib/redis";
import { fetchRazorpayOrderPayments } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

type GatewayEntity = { id?: string; order_id?: string; payment_id?: string; amount?: number; currency?: string; status?: string; error_code?: string; error_description?: string };
type GatewayPayload = { event?: string; payload?: { payment?: { entity?: GatewayEntity }; order?: { entity?: GatewayEntity }; refund?: { entity?: GatewayEntity } } };

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const eventId = req.headers.get("x-razorpay-event-id") ?? "";
  if (!verifyRazorpayWebhookSignature(rawBody, signature)) return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  if (!eventId || eventId.length > 200) return NextResponse.json({ error: "Missing webhook event id" }, { status: 400 });

  let payload: GatewayPayload;
  try { payload = JSON.parse(rawBody) as GatewayPayload; } catch { return NextResponse.json({ error: "Invalid webhook JSON" }, { status: 400 }); }
  if (!payload.event) return NextResponse.json({ error: "Missing webhook event type" }, { status: 400 });

  try {
    await prisma.paymentWebhookEvent.create({
      data: { gatewayEventId: eventId, eventType: payload.event, payload: payload as object },
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") {
      const previous = await prisma.paymentWebhookEvent.findUnique({ where: { gatewayEventId: eventId }, select: { status: true } });
      // Processed deliveries are idempotently acknowledged. Failed/interrupted
      // deliveries are retried below using Razorpay's same event id.
      if (previous?.status === "PROCESSED") return NextResponse.json({ success: true, duplicate: true });
      await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "RECEIVED", error: null } });
    } else {
    console.error("Unable to persist Razorpay webhook event", error);
    return NextResponse.json({ error: "Webhook persistence unavailable" }, { status: 503 });
    }
  }

  const payment = payload.payload?.payment?.entity;
  const order = payload.payload?.order?.entity;
  try {
    switch (payload.event) {
      case "payment.captured":
      case "order.paid": {
        const orderId = payment?.order_id ?? order?.id;
        if (!orderId) throw new Error("Captured payment is missing order details");
        // Razorpay's order.paid payload does not consistently include a payment entity.
        // Resolve the captured payment from the authenticated Orders API before settling.
        const captured = payment?.id && Number.isSafeInteger(payment.amount)
          ? payment
          : (await fetchRazorpayOrderPayments(orderId)).items.find((item) => item.status === "captured");
        if (!captured?.id || !Number.isSafeInteger(captured.amount)) throw new Error("Captured payment is missing payment or amount details");
        const result = await confirmRazorpayPayment({ orderId, paymentId: captured.id, amountPaise: captured.amount! });
        const booking = await prisma.booking.findUnique({ where: { id: result.bookingId }, select: { tripId: true } });
        if (booking) await invalidateSeatCache(booking.tripId);
        break;
      }
      case "payment.failed": {
        if (!payment?.order_id) throw new Error("Failed payment is missing order id");
        await recordRazorpayFailure({ orderId: payment.order_id, code: payment.error_code, description: payment.error_description });
        const row = await prisma.payment.findUnique({ where: { razorpayOrderId: payment.order_id }, select: { booking: { select: { tripId: true } } } });
        if (row) await invalidateSeatCache(row.booking.tripId);
        break;
      }
      case "refund.processed": {
        const refund = payload.payload?.refund?.entity;
        const paymentId = refund?.payment_id;
        if (!paymentId) throw new Error("Refund event is missing payment id");
        const existing = await prisma.payment.findUnique({ where: { razorpayPaymentId: paymentId } });
        if (existing) {
          await prisma.$transaction(async (tx) => {
            const refundRequest = await tx.refundRequest.findUnique({ where: { bookingId: existing.bookingId } });
            if (refundRequest) await tx.refundRequest.update({ where: { id: refundRequest.id }, data: { status: "PAID", processedAt: new Date(), adminMessage: `Razorpay refund ${refund?.id ?? "processed"} completed.` } });
            const fullRefund = typeof refund?.amount === "number" && refund.amount >= Math.round(Number(existing.amount) * 100);
            if (fullRefund) {
              await tx.payment.update({ where: { id: existing.id }, data: { status: "REFUNDED" } });
              await tx.booking.updateMany({ where: { id: existing.bookingId, status: "CANCELLED" }, data: { status: "REFUNDED" } });
            } else if (existing.status === "REFUND_PENDING") {
              await tx.payment.update({ where: { id: existing.id }, data: { status: "PAID" } });
            }
            await tx.bookingAuditLog.create({ data: { bookingId: existing.bookingId, action: "RAZORPAY_REFUND_PROCESSED", metadata: { paymentId, refundId: refund?.id ?? null, amountPaise: refund?.amount ?? null } } });
          }, { isolationLevel: "Serializable" });
        }
        break;
      }
      default:
        // Other subscribed events are durably recorded and safely acknowledged.
        break;
    }
    await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "PROCESSED", processedAt: new Date() } });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown webhook processing failure";
    await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "FAILED", error: message } }).catch((writeError) => console.error("Unable to mark webhook failed", writeError));
    if (error instanceof PaymentConfirmationError) {
      console.error("Razorpay captured payment could not be settled", { eventId, reason: message });
      return NextResponse.json({ error: "Payment requires reconciliation", retry: true }, { status: 500 });
    }
    console.error("Razorpay webhook processing failed", { eventId, error });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
