import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import { getLegacyTokenSecret, getRequiredSecret, isLegacyTokenAcceptanceEnabled } from "@/lib/secrets";

const ISSUER = "rajveer-travels-api";
const AUDIENCE = "rajveer-travels-ticket-qr";

function getTicketSecret() {
  return new TextEncoder().encode(getRequiredSecret("TICKET_QR_SECRET"));
}

export async function signTicketQr(input: {
  bookingId: string;
  tripId: string;
  ticketCode: string;
  seatNumbers: string[];
  expiresAt: Date;
}) {
  return new SignJWT({
    typ: "ticket_qr",
    bookingId: input.bookingId,
    tripId: input.tripId,
    ticketCode: input.ticketCode,
    seatNumbers: input.seatNumbers,
  })
    .setProtectedHeader({ alg: "HS256", typ: "ticket+JWT" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(input.expiresAt.getTime() / 1000))
    .sign(getTicketSecret());
}

export async function verifyTicketQr(token: string) {
  let payload: JWTPayload;
  try {
    const result = await jwtVerify(token, getTicketSecret(), {
      algorithms: ["HS256"],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (result.protectedHeader.typ !== "ticket+JWT" || result.payload.typ !== "ticket_qr") {
      throw new Error("Invalid ticket token type");
    }
    payload = result.payload;
  } catch (currentTokenError) {
    if (!isLegacyTokenAcceptanceEnabled()) throw currentTokenError;
    const legacySecret = getLegacyTokenSecret("LEGACY_TICKET_QR_SECRET");
    if (!legacySecret) throw currentTokenError;
    const legacy = await jwtVerify(token, new TextEncoder().encode(legacySecret), { algorithms: ["HS256"] });
    if (legacy.protectedHeader.typ !== "ticket+JWT" || legacy.payload.typ !== undefined ||
      legacy.payload.iss !== undefined || legacy.payload.aud !== undefined || typeof legacy.payload.exp !== "number") {
      throw new Error("Invalid legacy ticket token");
    }
    payload = legacy.payload;
  }
  if (
    typeof payload.exp !== "number" ||
    typeof payload.bookingId !== "string" ||
    typeof payload.tripId !== "string" ||
    typeof payload.ticketCode !== "string" ||
    !Array.isArray(payload.seatNumbers) ||
    payload.seatNumbers.some((seat) => typeof seat !== "string")
  ) {
    throw new Error("Invalid ticket payload");
  }
  return {
    bookingId: payload.bookingId,
    tripId: payload.tripId,
    ticketCode: payload.ticketCode,
    seatNumbers: payload.seatNumbers as string[],
  };
}
