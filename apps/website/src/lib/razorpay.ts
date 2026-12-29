import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";

/**
 * Razorpay payment gateway client.
 *
 * Creates orders, verifies payment signatures, and exposes the public key
 * needed by the client-side Razorpay checkout widget.
 *
 * Razorpay is configured through RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET.
 * When those env vars are missing, the helpers throw so the caller can fall
 * back to the manual UPI QR flow instead of silently succeeding.
 */

type RazorpayOrder = {
  id: string;
  amount: number; // paise
  currency: string;
  status: string;
};

type RazorpayOrderInput = {
  amount: number; // paise
  currency: string;
  receipt?: string;
  notes?: Record<string, string>;
};

type RazorpayVerifyInput = {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
};

export function getRazorpayConfigurationError(): string | null {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const missing = [
    !keyId ? "RAZORPAY_KEY_ID" : null,
    !keySecret ? "RAZORPAY_KEY_SECRET" : null,
  ].filter((name): name is string => name !== null);
  if (missing.length) return `Missing required payment configuration: ${missing.join(", ")}.`;
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId!)) return "RAZORPAY_KEY_ID has an invalid format; use a Razorpay test or live key ID.";
  return null;
}

function getCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const configError = getRazorpayConfigurationError();
  if (configError || !keyId || !keySecret) throw new Error(configError ?? "Payment credentials are unavailable.");
  return { keyId, keySecret };
}

function authHeader() {
  const { keyId, keySecret } = getCredentials();
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

const RAZORPAY_TIMEOUT_MS = 15_000;

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader(),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(`Razorpay API failed (${res.status}${res.statusText ? `: ${res.statusText}` : ""})`);
  }
  return (await res.json()) as T;
}

/**
 * Creates a Razorpay order for the given amount (in paise) and currency.
 */
export async function createRazorpayOrder(input: RazorpayOrderInput): Promise<RazorpayOrder> {
  const { keyId, keySecret } = getCredentials();
  const order = await new Razorpay({ key_id: keyId, key_secret: keySecret }).orders.create({
    amount: input.amount,
    currency: input.currency,
    receipt: input.receipt,
    notes: input.notes,
  });
  return { id: order.id, amount: Number(order.amount), currency: order.currency, status: order.status };
}

export async function createRazorpayRefund(input: { paymentId: string; amount: number; idempotencyKey: string; notes?: Record<string, string> }) {
  return request<{ id: string; status: string; amount: number }>(`/payments/${encodeURIComponent(input.paymentId)}/refund`, {
    method: "POST",
    headers: { "X-Refund-Idempotency": input.idempotencyKey },
    body: JSON.stringify({ amount: input.amount, speed: "normal", notes: input.notes }),
  });
}

export async function fetchRazorpayPayment(paymentId: string) {
  return request<{ id: string; order_id: string; amount: number; amount_refunded: number; currency: string; status: string }>(`/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
}

export async function fetchRazorpayRefund(refundId: string) {
  return request<{ id: string; payment_id: string; amount: number; status: string }>(`/refunds/${encodeURIComponent(refundId)}`, { method: "GET" });
}

export async function fetchRazorpayOrderPayments(orderId: string) {
  return request<{ items: Array<{ id: string; order_id: string; amount: number; currency: string; status: string }> }>(`/orders/${encodeURIComponent(orderId)}/payments`, { method: "GET" });
}

/**
 * Verifies a Razorpay payment signature using HMAC-SHA256.
 */
export function verifyRazorpaySignature(input: RazorpayVerifyInput): boolean {
  const { keySecret } = getCredentials();
  if (!input.razorpaySignature || !/^[a-fA-F0-9]+$/.test(input.razorpaySignature)) return false;
  const expected = createHmac("sha256", keySecret)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest("hex");
  const actualBuffer = Buffer.from(input.razorpaySignature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

export function verifyRazorpayWebhookSignature(body: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature || !/^[a-fA-F0-9]+$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const actualBuffer = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

/**
 * Returns the public Razorpay key id used by the client-side checkout widget.
 */
export function getRazorpayKeyId(): string {
  return getCredentials().keyId;
}

export function isRazorpayConfigured(): boolean {
  return getRazorpayConfigurationError() === null;
}
