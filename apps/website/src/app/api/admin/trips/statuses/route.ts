import { NextRequest, NextResponse } from "next/server";
import { TripJourneyStatusesResponseSchema } from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedTripWhere } from "@/lib/ownership";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });

  const states = await prisma.tripJourneyState.findMany({
    where: { trip: { isActive: true, deletedAt: null, departureTime: { gte: new Date() }, AND: [{ bus: { deletedAt: null } }, ownedTripWhere(guard.user)] } },
    orderBy: { trip: { departureTime: "asc" } },
    select: { tripId: true, status: true, updatedAt: true, startedAt: true, completedAt: true },
  });
  const response = TripJourneyStatusesResponseSchema.parse({
    items: states.map((state) => ({
      tripId: state.tripId,
      status: state.status,
      updatedAt: state.updatedAt.toISOString(),
      startedAt: state.startedAt?.toISOString() ?? null,
      completedAt: state.completedAt?.toISOString() ?? null,
    })),
  });
  return NextResponse.json(response, { headers: { "Cache-Control": "private, no-store" } });
}
