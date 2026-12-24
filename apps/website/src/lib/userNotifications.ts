import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { prisma } from "@/lib/prisma";
import PushToken from "@/models/PushToken";
import { logRedactedError } from "@rajveer/shared";

export type UserNotificationType = "ticket_sold" | "ticket_cancelled" | "new_complaint" | "complaint_update" | "role_changed" | "conductor_assigned" | "trip_departing_soon" | "cancellation_requested" | "cancellation_rejected" | "refund_initiated" | "refund_processed" | "refund_failed";

async function sendPush(userId: string, title: string, message: string, link?: string) {
  try {
    const devices = await PushToken.find({ userId }).select("token").lean();
    if (!devices.length) return;
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(devices.map((device) => ({ to: device.token, title, body: message, data: link ? { link } : {}, sound: "default" }))),
    });
    if (!response.ok) {
      console.error("Expo push delivery failed:", `${response.status} ${response.statusText}`);
      return;
    }
    const body = await response.json().catch(() => null) as { data?: Array<{ status?: string; details?: { error?: string } }> } | null;
    for (const ticket of body?.data ?? []) {
      if (ticket.status === "error") console.error("Expo push delivery failed:", ticket.details?.error ?? "Unknown Expo push error");
    }
    const invalid = (body?.data ?? []).flatMap((ticket, index) => ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered" ? [devices[index]?.token].filter((token): token is string => Boolean(token)) : []);
    if (invalid.length) await PushToken.deleteMany({ token: { $in: invalid } });
  } catch (error) {
    console.error("Push notification delivery failed:", error instanceof Error ? error.message : String(error));
    logRedactedError("Push notification delivery failed", error);
  }
}

export async function createUserNotification(input: {
  userId: string;
  type: UserNotificationType;
  title: string;
  message: string;
  link?: string;
  busId?: string;
  tripId?: string;
  bookingId?: string;
  complaintId?: string;
}) {
  const safeLink = input.link?.startsWith("/") && !input.link.startsWith("//") ? input.link.slice(0, 500) : undefined;
  await connectMongo();
  const notification = await Notification.create({
    userId: input.userId,
    type: input.type,
    title: input.title.trim().slice(0, 160),
    message: input.message.trim().slice(0, 2000),
    ...(safeLink ? { link: safeLink } : {}),
    ...(input.busId ? { busId: input.busId } : {}),
    ...(input.tripId ? { tripId: input.tripId } : {}),
    ...(input.bookingId ? { bookingId: input.bookingId } : {}),
    ...(input.complaintId ? { complaintId: input.complaintId } : {}),
  });
  await sendPush(input.userId, input.title, input.message, safeLink);
  return notification;
}

export async function notifyMainAdmins(input: Omit<Parameters<typeof createUserNotification>[0], "userId">) {
  const admins = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(admins.map((admin) => createUserNotification({ ...input, userId: admin.id })));
}
