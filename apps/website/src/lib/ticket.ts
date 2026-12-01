import { jwtVerify, SignJWT } from "jose";

function getTicketSecret() {
  const secret = process.env.TICKET_QR_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error("TICKET_QR_SECRET is not configured");
  return new TextEncoder().encode(secret);
}

export async function signTicketQr(input: {
  bookingId: string;
  tripId: string;
  ticketCode: string;
  seatNumbers: string[];
  expiresAt: Date;
}) {
  return new SignJWT({
    bookingId: input.bookingId,
    tripId: input.tripId,
    ticketCode: input.ticketCode,
    seatNumbers: input.seatNumbers,
  })
    .setProtectedHeader({ alg: "HS256", typ: "ticket+JWT" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(input.expiresAt.getTime() / 1000))
    .sign(getTicketSecret());
}

export async function verifyTicketQr(token: string) {
  const result = await jwtVerify(token, getTicketSecret(), { algorithms: ["HS256"] });
  const payload = result.payload;
  if (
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
