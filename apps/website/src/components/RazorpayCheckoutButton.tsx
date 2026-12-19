"use client";

import { useState } from "react";
import {
  CreateOrderResponseSchema,
  VerifyPaymentRequestSchema,
  VerifyPaymentResponseSchema,
} from "@rajveer/shared";

type CheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

let checkoutScript: Promise<void> | null = null;

async function cancelPendingPayment(bookingId: string) {
  const response = await fetch("/api/payments/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bookingId }),
    cache: "no-store",
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : "Could not release the seat hold.";
    throw new Error(message);
  }
}

function paymentFailureDescription(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("error" in value)) return undefined;
  const error = value.error;
  if (!error || typeof error !== "object" || !("description" in error)) return undefined;
  return typeof error.description === "string" ? error.description : undefined;
}

function loadRazorpayCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (checkoutScript) return checkoutScript;

  checkoutScript = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) resolve();
      else reject(new Error("Razorpay Checkout did not initialize."));
    };
    script.onerror = () => reject(new Error("Unable to load Razorpay Checkout. Check your connection and retry."));
    document.body.appendChild(script);
  }).catch((error: unknown) => {
    checkoutScript = null;
    throw error;
  });

  return checkoutScript;
}

export function RazorpayCheckoutButton({
  bookingId,
  idempotencyKey,
  disabled = false,
  onSuccess,
  onError,
  onBusyChange,
}: {
  bookingId: string;
  idempotencyKey: string;
  disabled?: boolean;
  onSuccess: () => void;
  onError: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function startCheckout() {
    if (busy || disabled) return;
    setBusy(true);
    onBusyChange?.(true);
    onError("");

    try {
      const orderResponse = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ bookingId }),
        cache: "no-store",
      });
      const orderBody: unknown = await orderResponse.json().catch(() => null);
      if (!orderResponse.ok) {
        const message = orderBody && typeof orderBody === "object" && "error" in orderBody && typeof orderBody.error === "string"
          ? orderBody.error
          : "Could not start payment.";
        throw new Error(message);
      }

      const order = CreateOrderResponseSchema.parse(orderBody);
      await loadRazorpayCheckout();
      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable.");

      let completed = false;
      const checkout = new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "Rajveer Travels",
        description: "Rajveer Travels ticket booking",
        handler: (result: CheckoutResult) => {
          completed = true;
          void (async () => {
            try {
              const request = VerifyPaymentRequestSchema.parse({ ...result, bookingId });
              const response = await fetch("/api/payments/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(request),
                cache: "no-store",
              });
              const responseBody: unknown = await response.json().catch(() => null);
              if (!response.ok) {
                const message = responseBody && typeof responseBody === "object" && "error" in responseBody && typeof responseBody.error === "string"
                  ? responseBody.error
                  : "Payment verification is pending.";
                throw new Error(message);
              }
              const verification = VerifyPaymentResponseSchema.parse(responseBody);
              if (!verification.verified || verification.status !== "PAID") {
                throw new Error("Payment is not confirmed yet. Check My Bookings before retrying.");
              }
              onSuccess();
            } catch (error) {
              onError(error instanceof Error ? error.message : "Payment verification is pending.");
            } finally {
              setBusy(false);
              onBusyChange?.(false);
            }
          })();
        },
        modal: {
          ondismiss: () => {
            if (!completed) {
              void cancelPendingPayment(bookingId)
                .then(() => onError("Payment was cancelled. Your seat hold has been released."))
                .catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not release the seat hold."))
                .finally(() => onBusyChange?.(false));
              setBusy(false);
            }
          },
        },
      });
      checkout.on("payment.failed", (failure: unknown) => {
        completed = true;
        setBusy(false);
        onBusyChange?.(false);
        void cancelPendingPayment(bookingId)
          .then(() => onError(paymentFailureDescription(failure) ?? "Payment failed. Your seat hold has been released."))
          .catch((error: unknown) => onError(error instanceof Error ? error.message : "Could not release the seat hold."));
      });
      checkout.open();
    } catch (error) {
      setBusy(false);
      onBusyChange?.(false);
      onError(error instanceof Error ? error.message : "Unable to start payment.");
    }
  }

  return (
    <button
      type="button"
      onClick={() => void startCheckout()}
      disabled={disabled || busy}
      className="mt-5 w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy ? "Opening secure checkout…" : "Pay securely with Razorpay"}
    </button>
  );
}
