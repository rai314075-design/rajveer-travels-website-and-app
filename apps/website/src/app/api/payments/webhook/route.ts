import type { NextRequest } from "next/server";
import { POST as receiveWebhook } from "@/app/api/payment/webhook/route";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return receiveWebhook(request);
}
