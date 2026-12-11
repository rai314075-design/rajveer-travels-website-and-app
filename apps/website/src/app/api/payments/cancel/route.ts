import type { NextRequest } from "next/server";
import { POST as cancelPayment } from "@/app/api/payment/cancel/route";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return cancelPayment(request);
}
