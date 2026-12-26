import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { getHistorySummary, isHistoryRange } from "@/lib/conductorHistory";

export async function GET(request: NextRequest) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  const range = request.nextUrl.searchParams.get("range");
  if (!isHistoryRange(range)) return NextResponse.json({ error: "Invalid history range." }, { status: 400 });
  const summary = await getHistorySummary(guard.user.id, range);
  return NextResponse.json(summary, { headers: { "Cache-Control": "private, no-store" } });
}
