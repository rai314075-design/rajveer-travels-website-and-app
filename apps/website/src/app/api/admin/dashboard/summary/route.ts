import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/requireAdmin";

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function istStart(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

function istEnd(date: string) {
  return new Date(`${date}T23:59:59.999+05:30`);
}

function istBucket(date: Date, unit: "day" | "week" | "month") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const day = `${values.year}-${values.month}-${values.day}`;
  if (unit === "day") return day;
  if (unit === "month") return `${values.year}-${values.month}`;

  const localDate = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  const weekStart = new Date(localDate);
  const dayOfWeek = (localDate.getUTCDay() + 6) % 7;
  weekStart.setUTCDate(localDate.getUTCDate() - dayOfWeek);
  return `${weekStart.getUTCFullYear()}-${String(weekStart.getUTCMonth() + 1).padStart(2, "0")}-${String(weekStart.getUTCDate()).padStart(2, "0")}`;
}

export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "from and to must be YYYY-MM-DD" }, { status: 400 });
  const from = istStart(parsed.data.from);
  const to = istEnd(parsed.data.to);
  const days = Math.floor((to.getTime() - from.getTime()) / 86400000) + 1;
  if (from >= to || days > 366) return NextResponse.json({ error: "Invalid date range. Use up to one year." }, { status: 400 });

  const [busesListed, routes, scheduledTrips, confirmedBookings, cancelled, passengerCancelled, adminCancelled, refund] = await Promise.all([
    prisma.bus.count({ where: { isActive: true } }),
    prisma.route.count({ where: { isActive: true } }),
    prisma.trip.count({ where: { isActive: true, departureTime: { gte: from, lte: to } } }),
    prisma.booking.count({ where: { status: "CONFIRMED", paymentStatus: "PAID", payment: { is: { status: "PAID" } }, createdAt: { gte: from, lte: to } } }),
    prisma.booking.count({ where: { status: "CANCELLED", cancelledAt: { gte: from, lte: to } } }),
    prisma.booking.count({ where: { status: "CANCELLED", cancelledAt: { gte: from, lte: to }, cancelledByAdmin: false } }),
    prisma.booking.count({ where: { status: "CANCELLED", cancelledAt: { gte: from, lte: to }, cancelledByAdmin: true } }),
    prisma.refundRequest.aggregate({ where: { status: "REQUESTED", booking: { cancelledAt: { gte: from, lte: to } } }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const denominator = cancelled + confirmedBookings;
  const cancellationRate = denominator ? Math.round((cancelled / denominator) * 1000) / 10 : 0;
  const grouped = await prisma.booking.findMany({
    where: { status: "CANCELLED", cancelledAt: { gte: from, lte: to } },
    select: { cancelledAt: true },
    orderBy: { cancelledAt: "asc" },
  });
  const unit = days <= 14 ? "day" : days <= 90 ? "week" : "month";
  const buckets = new Map<string, number>();
  for (const row of grouped) {
    if (!row.cancelledAt) continue;
    const key = istBucket(row.cancelledAt, unit);
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return NextResponse.json({
    busesListed, routes, scheduledTrips, confirmedBookings, cancelledTickets: cancelled,
    cancelledByPassenger: passengerCancelled, cancelledByAdmin: adminCancelled,
    cancellationRate, refundsPending: { count: refund._count._all, amount: Number(refund._sum.amount ?? 0) },
    cancelledSeries: [...buckets].map(([label, count]) => ({ label, count })),
    range: { from: parsed.data.from, to: parsed.data.to, unit },
  });
}
