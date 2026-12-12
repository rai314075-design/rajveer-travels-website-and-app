import { connectMongo } from "@/lib/mongodb";
import Notification from "@/models/Notification";
import { prisma } from "@/lib/prisma";

export type UserNotificationType = "ticket_sold" | "ticket_cancelled" | "new_complaint" | "complaint_update" | "role_changed" | "conductor_assigned" | "trip_departing_soon";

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
  return Notification.create({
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
}

export async function notifyMainAdmins(input: Omit<Parameters<typeof createUserNotification>[0], "userId">) {
  const admins = await prisma.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(admins.map((admin) => createUserNotification({ ...input, userId: admin.id })));
}
