import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import BookingHistoryClient from "@/components/BookingHistoryClient";
import { expireBookingHold } from "@/lib/bookingPayment";
import { createPerfTiming } from "@/lib/perfTiming";

export default async function SettingsPage() {
  const perf = createPerfTiming("/settings:my-bookings");
  const sessionUser = await getCustomSession();
  if (!sessionUser) redirect("/login");

  const expiredBookings = await perf.db("booking.findMany expired holds", () => prisma.booking.findMany({
    where: { userId: sessionUser.id, status: "PENDING", paymentStatus: "UNPAID", holdExpiresAt: { lte: new Date() } },
    select: { id: true },
    take: 100,
  }));
  await Promise.all(expiredBookings.map((booking) => expireBookingHold(booking.id)));

  const bookings = await perf.db("booking.findMany user history", () => prisma.booking.findMany({
    where: { userId: sessionUser.id, hiddenByUserAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      totalAmount: true,
      status: true,
      paymentStatus: true,
      refundStatus: true,
      bookingCode: true,
      holdExpiresAt: true,
      createdAt: true,
      passengerInfo: true,
      trip: {
        select: {
          departureTime: true,
          arrivalTime: true,
          bus: { select: { busNumber: true, ownerPhone: true } },
          route: { select: { source: true, destination: true, pickupPoint: true, dropPoint: true } },
        },
      },
      payment: { select: { status: true } },
      refundRequest: { select: { status: true } },
    },
  }));
  const hasConductorAccess = sessionUser.role === "CONDUCTOR" || sessionUser.role === "SUPER_ADMIN";

  perf.finish();
  return (
    <section className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-brand-700">Rajveer Travels</p>
      <h1 className="mt-2 text-3xl font-bold text-gray-900">Settings</h1>
      <p className="mt-2 text-gray-500">Manage your account, bookings and sign-in options.</p>

      <div className="mt-8 divide-y rounded-2xl border border-gray-200 bg-white shadow-sm">
        {hasConductorAccess && <a href="/conductor/dashboard" className="flex items-center justify-between bg-brand-50 p-5 transition hover:bg-brand-100">
          <span>
            <strong className="block text-brand-800">Conductor Dashboard</strong>
            <span className="text-sm text-brand-700">Review trips and check passengers in.</span>
          </span>
          <span className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white">Open</span>
        </a>}
        <a href="/profile" className="flex items-center justify-between p-5 hover:bg-gray-50">
          <span>
            <strong className="block text-gray-900">Profile</strong>
            <span className="text-sm text-gray-500">Update your personal information and verification.</span>
          </span>
          <span className="text-brand-700">Open</span>
        </a>
        <form method="post" action="/api/logout">
          <button type="submit" className="flex w-full items-center justify-between p-5 text-left text-red-700 hover:bg-red-50">
            <span>
              <strong className="block">Log out</strong>
              <span className="text-sm text-red-600">End your current session.</span>
            </span>
            <span>Sign out</span>
          </button>
        </form>
      </div>

      <BookingHistoryClient initialBookings={bookings as any} />
    </section>
  );
}
