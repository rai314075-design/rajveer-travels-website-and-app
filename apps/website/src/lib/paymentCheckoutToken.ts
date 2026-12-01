import { SignJWT, jwtVerify } from "jose";

export interface PaymentCheckoutClaims {
  bookingId: string;
  orderId: string;
  userId: string;
  returnUri: string;
}

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error("JWT_SECRET is not configured");
  return new TextEncoder().encode(value);
}

export async function signPaymentCheckoutToken(claims: PaymentCheckoutClaims) {
  return new SignJWT({ ...claims, typ: "payment_checkout" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("3m")
    .sign(secret());
}

export async function verifyPaymentCheckoutToken(token: string): Promise<PaymentCheckoutClaims> {
  const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
  if (payload.typ !== "payment_checkout" || typeof payload.bookingId !== "string" || typeof payload.orderId !== "string" || typeof payload.userId !== "string" || typeof payload.returnUri !== "string") {
    throw new Error("Invalid payment checkout token");
  }
  return { bookingId: payload.bookingId, orderId: payload.orderId, userId: payload.userId, returnUri: payload.returnUri };
}

export function isAllowedPaymentReturnUri(value: string) {
  try {
    const url = new URL(value);
    if (url.search || url.hash || url.username || url.password) return false;
    if (url.protocol === "rajveertravels:" && url.hostname === "payment" && url.pathname === "/callback" && !url.port) return true;
    return process.env.NODE_ENV !== "production" && url.protocol === "exp:" && url.pathname === "/--/payment/callback" && Boolean(url.port) && isPrivateHost(url.hostname);
  } catch {
    return false;
  }
}

function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match = host.match(/^172\.(\d{1,2})\.\d{1,3}\.\d{1,3}$/);
  return Boolean(match && Number(match[1]) >= 16 && Number(match[1]) <= 31);
}
