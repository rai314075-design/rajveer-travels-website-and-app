import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** Verify a bearer CRON_SECRET header in constant time. */
export function isAuthorizedCronRequest(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  const supplied = Buffer.from(req.headers.get("authorization") ?? "", "utf8");
  if (expected.length !== supplied.length) return false;
  return timingSafeEqual(expected, supplied);
}
