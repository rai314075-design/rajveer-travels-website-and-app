import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyRazorpayWebhookSignature } from "@/lib/razorpay";
import { confirmRazorpayPayment, DuplicatePaymentConfirmationError, PaymentConfirmationError, recordRazorpayFailure } from "@/lib/bookingPayment";
import { invalidateSeatCache } from "@/lib/redis";
import { fetchRazorpayOrderPayments } from "@/lib/razorpay";
import { createUserNotification, notifyMainAdmins } from "@/lib/userNotifications";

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
        if (captured.currency !== "INR") {
          const reason = `Captured payment currency mismatch for event ${eventId}`;
          console.error("Razorpay payment requires reconciliation", { eventId, reason });
          await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "FAILED", error: reason } });
          return NextResponse.json({ success: true, reconciliationRequired: true });
        }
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
          const transition = await prisma.$transaction(async (tx) => {
            const refundRequest = await tx.refundRequest.findUnique({ where: { bookingId: existing.bookingId } });
            const updatedRequest = refundRequest ? await tx.refundRequest.updateMany({ where: { id: refundRequest.id, status: { in: ["APPROVED", "PROCESSING"] } }, data: { status: "PAID", processedAt: new Date(), adminMessage: `Razorpay refund ${refund?.id ?? "processed"} completed.`, refundedAmount: refundRequest.amount } }) : { count: 0 };
            await tx.booking.updateMany({ where: { id: existing.bookingId, refundStatus: "INITIATED" }, data: { refundStatus: "REFUNDED", refundedAmount: refundRequest?.amount ?? existing.amount } });
            const fullRefund = typeof refund?.amount === "number" && refund.amount >= Math.round(Number(existing.amount) * 100);
            if (fullRefund) {
              await tx.payment.update({ where: { id: existing.id }, data: { status: "REFUNDED" } });
              await tx.booking.updateMany({ where: { id: existing.bookingId, status: "CANCELLED" }, data: { status: "REFUNDED" } });
            } else if (existing.status === "REFUND_PENDING") {
              await tx.payment.update({ where: { id: existing.id }, data: { status: "PAID" } });
            }
            if (updatedRequest.count) await tx.bookingAuditLog.create({ data: { bookingId: existing.bookingId, action: "RAZORPAY_REFUND_PROCESSED", metadata: { paymentId, refundId: refund?.id ?? null, amountPaise: refund?.amount ?? null } } });
            return { notified: updatedRequest.count === 1, refundRequest };
          }, { isolationLevel: "Serializable" });
          if (transition.notified) {
            const booking = await prisma.booking.findUnique({ where: { id: existing.bookingId }, include: { user: { select: { name: true } }, trip: { include: { bus: { select: { id: true, ownerId: true, busNumber: true } }, route: { select: { source: true, destination: true } } } } } });
            if (booking) {
              const reasonLabels: Record<string, string> = { CHANGE_OF_PLANS: "Change of plans", WRONG_DATE_ROUTE: "Wrong date or route", EMERGENCY: "Emergency", FOUND_ALTERNATIVE: "Found another option", OTHER: "Other" };
              const reason = transition.refundRequest?.reason ?? "OTHER";
              const reasonText = `${reasonLabels[reason] ?? reason}${transition.refundRequest?.note ? ` — ${transition.refundRequest.note}` : ""}`;
              const refundedAmount = typeof refund?.amount === "number" ? (refund.amount / 100).toFixed(2) : transition.refundRequest?.amount.toFixed(2) ?? "0.00";
              const message = `Refund of INR ${refundedAmount} was processed for ${booking.user.name}'s booking ${booking.id} (${booking.trip.bus.busNumber}, ${booking.trip.route.source} to ${booking.trip.route.destination}). Cancellation reason: ${reasonText}.`;
              await Promise.all([
                createUserNotification({ userId: booking.trip.bus.ownerId, type: "refund_processed", title: "Passenger refund processed", message, bookingId: booking.id, tripId: booking.tripId, busId: booking.trip.bus.id, link: "/admin/cancellations" }).catch((error) => console.error("Unable to notify bus owner about completed refund", error)),
                notifyMainAdmins({ type: "refund_processed", title: "Passenger refund processed", message, bookingId: booking.id, tripId: booking.tripId, busId: booking.trip.bus.id, link: "/super-admin/cancellations" }).catch((error) => console.error("Unable to notify main admins about completed refund", error)),
                createUserNotification({ userId: booking.userId, type: "refund_processed", title: "Refund processed", message: "Your ticket refund has been processed by the payment provider.", bookingId: booking.id, tripId: booking.tripId, link: `/ticket/${encodeURIComponent(booking.id)}` }).catch((error) => console.error("Unable to notify passenger about completed refund", error)),
              ]);
            }
          }
        }
        break;
      }
      case "refund.failed": {
        const refund = payload.payload?.refund?.entity;
        const paymentId = refund?.payment_id;
        if (!paymentId) throw new Error("Failed refund event is missing payment id");
        const existing = await prisma.payment.findUnique({ where: { razorpayPaymentId: paymentId } });
        if (existing) {
          const booking = await prisma.booking.findUnique({ where: { id: existing.bookingId }, select: { userId: true, tripId: true, trip: { select: { bus: { select: { ownerId: true } } } } } });
          await prisma.$transaction(async (tx) => {
          const request = await tx.refundRequest.findUnique({ where: { bookingId: existing.bookingId } });
          if (request && request.status === "APPROVED") await tx.refundRequest.update({ where: { id: request.id }, data: { status: "FAILED", refundError: "Razorpay reported that the refund failed." } });
          await tx.booking.updateMany({ where: { id: existing.bookingId, refundStatus: "INITIATED" }, data: { refundStatus: "FAILED", refundError: "Razorpay reported that the refund failed." } });
          await tx.bookingAuditLog.create({ data: { bookingId: existing.bookingId, action: "RAZORPAY_REFUND_FAILED", metadata: { paymentId, refundId: refund?.id ?? null } } });
          }, { isolationLevel: "Serializable" });
          if (booking) await Promise.all([
            createUserNotification({ userId: booking.trip.bus.ownerId, type: "refund_failed", title: "Refund failed", message: "A ticket refund failed at the payment provider. Review the cancellation request.", bookingId: existing.bookingId, tripId: booking.tripId, link: "/admin/cancellations" }).catch((error) => console.error("Unable to notify bus owner about refund failure", error)),
            notifyMainAdmins({ type: "refund_failed", title: "Refund failed", message: "A ticket refund failed at the payment provider. Review the cancellation request.", bookingId: existing.bookingId, tripId: booking.tripId, link: "/super-admin/cancellations" }).catch((error) => console.error("Unable to notify main admins about refund failure", error)),
          ]);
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
    if (error instanceof DuplicatePaymentConfirmationError) {
      const reconciliationMessage = `${message}; refund required for the second captured payment.`;
      await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "DUPLICATE_PAYMENT", error: reconciliationMessage } }).catch((writeError) => console.error("Unable to flag duplicate Razorpay payment for refund", { eventId, writeError }));
      console.error("Duplicate Razorpay payment requires refund", { eventId, reason: reconciliationMessage });
      return NextResponse.json({ success: true, duplicatePayment: true, refundRequired: true });
    }
    await prisma.paymentWebhookEvent.update({ where: { gatewayEventId: eventId }, data: { status: "FAILED", error: message } }).catch((writeError) => console.error("Unable to mark webhook failed", writeError));
    if (error instanceof PaymentConfirmationError) {
      console.error("Razorpay captured payment could not be settled", { eventId, reason: message });
      return NextResponse.json({ error: "Payment requires reconciliation", retry: true }, { status: 500 });
    }
    console.error("Razorpay webhook processing failed", { eventId, error });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
