import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingJourneyDetailsResponseSchema, BookingJourneyDetailsSchema } from "@rajveer/shared";
import { getBookingJourneyDetails } from "@/lib/bookingJourneyDetails";
import { bookingJourneyLimiter, RateLimiter } from "@/lib/rate-limiter";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  bookingId: z.string().trim().min(1).max(64).optional(),
});

export async function GET(request: Request) {
  const user = await getCustomSession();
  if (!user) return NextResponse.json({ error: "Log in to view booking details" }, { status: 401 });
  const rateResult = await bookingJourneyLimiter.limit(user.id);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const parsed = querySchema.safeParse({
    bookingId: new URL(request.url).searchParams.get("bookingId") ?? undefined,
  });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const items = await getBookingJourneyDetails(user.id, parsed.data.bookingId);
  const validItems = items.flatMap((item) => {
    const parsedItem = BookingJourneyDetailsSchema.safeParse(item);
    if (!parsedItem.success) {
      console.warn("Skipping invalid booking journey details item", { bookingId: item.bookingId });
      return [];
    }
    return [parsedItem.data];
  });
  if (parsed.data.bookingId && validItems.length === 0) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const response = BookingJourneyDetailsResponseSchema.parse({ items: validItems });
  const result = NextResponse.json(response, {
    headers: { "Cache-Control": "private, no-store" },
  });
  Object.entries(rateResult.headers).forEach(([key, value]) => result.headers.set(key, value));
  return result;
}
