import type { NextRequest } from "next/server";
import { POST as createOrder } from "@/app/api/payment/create-order/route";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return createOrder(request);
}
