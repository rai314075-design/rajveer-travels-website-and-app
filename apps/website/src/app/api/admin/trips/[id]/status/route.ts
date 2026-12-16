import { NextRequest, NextResponse } from "next/server";
import {
  TRIP_JOURNEY_TRANSITIONS,
  type TripJourneyStatus,
  TripJourneyStatusUpdateSchema,
} from "@rajveer/shared";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { ownedTripWhere } from "@/lib/ownership";
import { adminLimiter, RateLimiter } from "@/lib/rate-limiter";
import { isValidRecordId } from "@/lib/recordId";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

class StatusUpdateError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: guard.status });
  if (!isValidRecordId(params.id)) return NextResponse.json({ error: "Invalid trip ID" }, { status: 400 });
  const rateResult = await adminLimiter.limit(guard.user.id);
  if (!rateResult.success) return RateLimiter.createRateLimitResponse(rateResult);

  const parsed = TripJourneyStatusUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const accessibleTrip = await tx.trip.findFirst({ where: { id: params.id, ...ownedTripWhere(guard.user) }, select: { id: true } });
      if (!accessibleTrip) throw new StatusUpdateError("Trip not found.", 404);
      const state = await tx.tripJourneyState.findUnique({ where: { tripId: params.id } });
      if (!state) {
        throw new StatusUpdateError(
          "Trip journey state was not initialized.",
          409,
        );
      }

      if (state.status === parsed.data.status) {
        return {
          tripId: state.tripId,
          previousStatus: state.status,
          status: state.status,
          updatedAt: state.updatedAt,
          startedAt: state.startedAt,
          completedAt: state.completedAt,
        };
      }
      const allowedNextStatuses: readonly TripJourneyStatus[] = TRIP_JOURNEY_TRANSITIONS[state.status];
      if (!allowedNextStatuses.includes(parsed.data.status)) {
        throw new StatusUpdateError(`Cannot change trip status from ${state.status} to ${parsed.data.status}.`, 409);
      }

      const now = new Date();
      const startedAt = state.startedAt ??
        (["STARTED", "ON_TIME", "DELAYED", "ARRIVING", "COMPLETED"].includes(parsed.data.status) ? now : null);
      const completedAt = parsed.data.status === "COMPLETED" ? now : state.completedAt;
      const updated = await tx.tripJourneyState.updateMany({
        where: { id: state.id, status: state.status },
        data: {
          status: parsed.data.status,
          ...(startedAt ? { startedAt } : {}),
          ...(completedAt ? { completedAt } : {}),
          updatedAt: now,
        },
      });
      if (updated.count !== 1) throw new StatusUpdateError("Trip status changed concurrently. Refresh and retry.", 409);

      await tx.tripStatusHistory.create({
        data: {
          tripId: state.tripId,
          previousStatus: state.status,
          status: parsed.data.status,
          source: "ADMIN",
          actorId: guard.user.id,
          note: parsed.data.note || null,
        },
      });

      if (parsed.data.status === "COMPLETED") {
        await tx.booking.updateMany({
          where: { tripId: state.tripId, status: "BOARDED" },
          data: { status: "COMPLETED", completedAt: now },
        });
      }

      return {
        tripId: state.tripId,
        previousStatus: state.status,
        status: parsed.data.status,
        updatedAt: now,
        startedAt,
        completedAt,
      };
    });

    const response = NextResponse.json({
      ...result,
      updatedAt: result.updatedAt.toISOString(),
      startedAt: result.startedAt?.toISOString() ?? null,
      completedAt: result.completedAt?.toISOString() ?? null,
    }, { headers: { "Cache-Control": "private, no-store" } });
    Object.entries(rateResult.headers).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    if (error instanceof StatusUpdateError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return NextResponse.json({ error: "Trip not found" }, { status: 404 });
    }
    logRedactedError("Could not update trip journey status", error);
    return NextResponse.json({ error: "Could not update trip journey status" }, { status: 500 });
  }
}
