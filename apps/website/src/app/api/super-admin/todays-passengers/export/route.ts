import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/requireAdmin";
import { auditPassengerListLoad, currentIstDate, loadTodaysPassengers, passengerQuerySchema } from "@/lib/todaysPassengers";
import { passengerExportLimiter, RateLimiter } from "@/lib/rate-limiter";
import { logRedactedError } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";

function csv(value: unknown) {
  const text = value == null ? "" : String(value);
  const spreadsheetSafe = /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
  return `"${spreadsheetSafe.replace(/"/g, '""')}"`;
}

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });
  const limit = await passengerExportLimiter.limit(auth.user.id);
  if (!limit.success) return RateLimiter.createRateLimitResponse(limit);
  const parsed = passengerQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.date && parsed.data.date !== currentIstDate()) return NextResponse.json({ error: "Only today's passenger list is available." }, { status: 400 });
  try {
    const actor = { id: auth.user.id, role: auth.user.role };
    const result = await loadTodaysPassengers({ actor, query: parsed.data, allRows: true });
    await auditPassengerListLoad({ request, actor, date: parsed.data.date ?? currentIstDate(), scope: parsed.data });
    await prisma.auditLog.create({ data: {
      actorId: auth.user.id,
      action: "TODAYS_PASSENGERS_EXPORT",
      targetId: parsed.data.date ?? currentIstDate(),
      after: { role: auth.user.role, rowCount: result.rows.length, scope: { operatorId: parsed.data.operatorId, busId: parsed.data.busId, routeId: parsed.data.routeId, tripId: parsed.data.tripId } },
    } });
    const headers = ["Trip", "Departure", "Bus", "Route", "Operator", "Passenger", "Seat", "Ticket", "Pickup", "Drop", "Fare paid", "Boarded", "Boarded at", "Phone", "Email"];
    const lines = [headers, ...result.rows.map((row) => [row.trip.id, row.trip.departureTime, row.trip.bus.busNumber, `${row.trip.route.source} - ${row.trip.route.destination}`, row.trip.bus.operatorName, row.passengerName, row.seatNumber, row.ticketCode, row.pickupPoint, row.dropPoint, row.farePaid, row.boarded ? "Yes" : "No", row.boardedAt, row.phone, row.email])].map((line) => line.map(csv).join(","));
    return new NextResponse(lines.join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="passengers-${currentIstDate()}.csv"`, "Cache-Control": "private, no-store", ...limit.headers } });
  } catch (error) {
    logRedactedError("Could not export super-admin passenger list", error);
    return NextResponse.json({ error: "Could not export passengers." }, { status: 500 });
  }
}
