import { NextRequest, NextResponse } from "next/server";
import { POST as requestCancellation } from "../[id]/cancel/route";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { bookingId?: unknown } | null;
  if (!body || typeof body.bookingId !== "string" || !body.bookingId.trim()) {
    return NextResponse.json({ error: "bookingId is required", code: "INVALID_BOOKING_ID" }, { status: 400 });
  }
  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.delete("content-length");
  const forwarded = new NextRequest(request.url, { method: "POST", headers: forwardedHeaders, body: JSON.stringify(body) });
  return requestCancellation(forwarded, { params: { id: body.bookingId } });
}
