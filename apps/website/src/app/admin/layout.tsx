

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

async function ensureAdmin() {
  const sessionUser = await getCustomSession();
  if (!sessionUser) redirect("/");

  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { role: true, isActive: true },
  });

  if ((user?.role !== "ADMIN" && user?.role !== "SUPER_ADMIN") || !user.isActive) redirect("/");
  return user;
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await ensureAdmin();

  return (
    <div className="flex min-h-[calc(100vh-80px)] flex-col bg-gray-100 lg:flex-row">
      <aside className="w-full bg-gray-950 p-4 text-gray-200 lg:sticky lg:top-0 lg:min-h-[calc(100vh-80px)] lg:w-64">
        <div className="mb-5 flex items-center justify-between">
          <div><p className="text-xs uppercase tracking-[0.2em] text-orange-300">Rajveer</p><p className="mt-1 text-lg font-bold text-white">{user.role === "SUPER_ADMIN" ? "Main admin" : "Operator console"}</p></div>
          <a href="/" className="text-xs font-semibold text-gray-400 hover:text-white">View site</a>
        </div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">Operations</p>
        <nav className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
          {user.role === "SUPER_ADMIN" && <a href="/admin" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Main dashboard</a>}
          <a href="/admin/buses" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Buses</a>
          <a href="/admin/bus/create" className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">Create Bus Layout</a>
          <a href="/admin/routes" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Routes</a>
          <a href="/admin/trips" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Trips & Dates</a>
          {user.role === "SUPER_ADMIN" && <a href="/admin/users" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Users / Roles</a>}
          {user.role === "SUPER_ADMIN" && <a href="/admin/audit" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Audit log</a>}
          <a href="/admin/conductors" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">{user.role === "ADMIN" ? "My Conductors" : "Conductor Assignments"}</a>
          <a href="/admin/bookings" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">All Bookings</a>
          <a href="/admin/scan" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Scan / Board</a>
          {user.role === "ADMIN" && <a href="/admin/todays-passengers" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Today’s Passengers</a>}
          {user.role === "SUPER_ADMIN" && <a href="/super-admin/todays-passengers" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Today’s Passengers</a>}
          {user.role === "SUPER_ADMIN" && <a href="/admin/sold-out-buses" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Sold-Out Bus Listings</a>}
          {user.role === "SUPER_ADMIN" && <a href="/admin/expired-buses" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Expired Buses</a>}
        </nav>
        <p className="mb-2 mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">Support</p>
        {user.role === "SUPER_ADMIN" && <nav className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
          <a href="/admin/notifications" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Notifications</a>
          <a href="/admin/support" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Complaints & Refunds</a>
          <a href="/super-admin/cancellations" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">All Cancellation Requests</a>
          <a href="/super-admin/payment-webhooks" className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-gray-800">Payment Webhook Events</a>
        </nav>}
      </aside>
      <div className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</div>
    </div>
  );
}
