import { NextRequest, NextResponse } from "next/server";
import { isConductor } from "@/lib/isConductor";
import { getHistoryTrips, isHistoryRange } from "@/lib/conductorHistory";

type Cursor = { departureTime: string; id: string };
function decodeCursor(value: string | null): Cursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<Cursor>;
    if (typeof parsed.id !== "string" || !parsed.id || typeof parsed.departureTime !== "string" || !Number.isFinite(Date.parse(parsed.departureTime))) return null;
    return { id: parsed.id, departureTime: parsed.departureTime };
  } catch { return null; }
}

export async function GET(request: NextRequest) {
  const guard = await isConductor(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (guard.user.role !== "CONDUCTOR") return NextResponse.json({ error: "Conductor access required." }, { status: 403 });
  const range = request.nextUrl.searchParams.get("range");
  if (!isHistoryRange(range)) return NextResponse.json({ error: "Invalid history range." }, { status: 400 });
  const rawCursor = request.nextUrl.searchParams.get("cursor");
  const cursor = decodeCursor(rawCursor);
  if (rawCursor && !cursor) return NextResponse.json({ error: "Invalid cursor." }, { status: 400 });
  const rows = await getHistoryTrips(guard.user.id, range, cursor ? { departureTime: new Date(cursor.departureTime), id: cursor.id } : null, 21);
  const hasMore = rows.length > 20;
  const items = rows.slice(0, 20).map((row) => ({ ...row, ticketsChecked: Number(row.ticketsChecked) }));
  const last = items.at(-1);
  const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({ departureTime: last.departureTime.toISOString(), id: last.id })).toString("base64url") : null;
  return NextResponse.json({ trips: items, nextCursor }, { headers: { "Cache-Control": "private, no-store" } });
}
