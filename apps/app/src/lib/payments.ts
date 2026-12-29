import Constants, { AppOwnership, ExecutionEnvironment } from "expo-constants";
import * as ExpoLinking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import {
  CreateOrderResponseSchema,
  VerifyPaymentResponseSchema,
  type CreateOrderResponse,
  logRedactedError,
} from "@rajveer/shared";
import { api } from "./api";

type CustomerPrefill = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
};

function isExpoGo(): boolean {
  return (
    Constants.expoGoConfig != null ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === AppOwnership.Expo
  );
}

function checkoutError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (error && typeof error === "object" && "description" in error && typeof error.description === "string") {
    return new Error(error.description);
  }
  return new Error("Payment was not completed. You can retry while the seat hold is active.");
}

export async function payForBooking(input: {
  bookingId: string;
  idempotencyKey: string;
  customer?: CustomerPrefill;
}): Promise<void> {
  const useHostedCheckout = isExpoGo() || Platform.OS === "web";
  const returnUri = useHostedCheckout ? ExpoLinking.createURL("payment/callback") : undefined;
  const order = await api<CreateOrderResponse>("/api/payments/create-order", {
    method: "POST",
    body: { bookingId: input.bookingId, ...(returnUri ? { returnUri } : {}) },
    headers: { "Idempotency-Key": input.idempotencyKey },
    schema: CreateOrderResponseSchema,
  });

  if (useHostedCheckout) {
    if (!returnUri || !order.checkoutUrl) throw new Error("Hosted checkout is unavailable. Please try again.");
    const response = await WebBrowser.openAuthSessionAsync(order.checkoutUrl, returnUri);
    if (response.type !== "success") {
      await api("/api/payments/cancel", { method: "POST", body: { bookingId: input.bookingId } }).catch((cancelError: unknown) => {
        logRedactedError("Could not release seat hold after hosted checkout cancellation", cancelError);
      });
      throw new Error("Payment was cancelled. Your seat hold has been released.");
    }
    const callback = new URL(response.url);
    if (callback.searchParams.get("success") !== "1") {
      throw new Error("Payment status is pending. Check My Bookings before retrying.");
    }
    return;
  }

  const { default: RazorpayCheckout } = await import("react-native-razorpay");
  let payment: Awaited<ReturnType<typeof RazorpayCheckout.open>>;
  try {
    payment = await RazorpayCheckout.open({
      key: order.keyId,
      order_id: order.orderId,
      amount: String(order.amount),
      currency: order.currency,
      name: "Rajveer Travels",
      description: "Rajveer Travels ticket booking",
      prefill: {
        ...(input.customer?.name ? { name: input.customer.name } : {}),
        ...(input.customer?.email ? { email: input.customer.email } : {}),
        ...(input.customer?.phone ? { contact: input.customer.phone.replace(/\D/g, "") } : {}),
      },
      theme: { color: "#C84310" },
    });
  } catch (error) {
    await api("/api/payments/cancel", { method: "POST", body: { bookingId: input.bookingId } }).catch((cancelError: unknown) => {
      logRedactedError("Could not release seat hold after payment failure", cancelError);
    });
    throw checkoutError(error);
  }

  const verification = await api("/api/payments/verify", {
    method: "POST",
    body: { ...payment, bookingId: input.bookingId },
    schema: VerifyPaymentResponseSchema,
  });
  if (!verification.verified || verification.status !== "PAID") {
    throw new Error("Payment is not confirmed yet. Check My Bookings before retrying.");
  }
}
