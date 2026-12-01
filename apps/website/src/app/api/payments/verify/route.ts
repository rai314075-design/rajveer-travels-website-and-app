import type { NextRequest } from "next/server";
import { POST as verifyPayment } from "@/app/api/payment/verify/route";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return verifyPayment(request);
}
