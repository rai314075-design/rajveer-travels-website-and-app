import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cronAuth";
import { prisma } from "@/lib/prisma";
import { createUserNotification, notifyMainAdmins } from "@/lib/userNotifications";
import { logRedactedError } from "@rajveer/shared";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const pending = await prisma.refundRequest.findMany({
    where: { status: "REQUESTED", createdAt: { lte: cutoff }, reminderNotifiedAt: null },
    select: { id: true, bookingId: true, booking: { select: { tripId: true, trip: { select: { bus: { select: { ownerId: true } } } } } } },
    take: 200,
  });
  let notified = 0;
  for (const requestRow of pending) {
    const claimedAt = new Date();
    const claimed = await prisma.refundRequest.updateMany({ where: { id: requestRow.id, status: "REQUESTED", reminderNotifiedAt: null }, data: { reminderNotifiedAt: claimedAt } });
    if (!claimed.count) continue;
    const alert = { type: "cancellation_requested" as const, title: "Cancellation request pending", message: "A cancellation request has been waiting for more than 24 hours. Please call the passenger and review it.", bookingId: requestRow.bookingId, tripId: requestRow.booking.tripId, link: "/admin/cancellations" };
    const [ownerSent, adminSent] = await Promise.all([
      createUserNotification({ ...alert, userId: requestRow.booking.trip.bus.ownerId })
        .then(() => true)
        .catch((error) => { logRedactedError("Unable to send cancellation reminder to bus owner", error); return false; }),
      notifyMainAdmins({ ...alert, link: "/super-admin/cancellations" })
        .then(() => true)
        .catch((error) => { logRedactedError("Unable to send cancellation reminder to main admins", error); return false; }),
    ]);
    if (ownerSent || adminSent) {
      notified += 1;
    } else {
      // Release the claim so the next hourly run retries when both deliveries failed.
      await prisma.refundRequest.updateMany({
        where: { id: requestRow.id, status: "REQUESTED", reminderNotifiedAt: claimedAt },
        data: { reminderNotifiedAt: null },
      }).catch((error) => logRedactedError("Unable to release failed cancellation reminder claim", error));
    }
  }
  return NextResponse.json({ success: true, notified });
}
