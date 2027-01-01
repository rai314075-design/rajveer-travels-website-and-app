import { formatDate, formatDateTime, formatTime } from "@/lib/formatDate";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import { redirect } from "next/navigation";
import SoldOutActions from "./SoldOutActions";

export default async function AdminSoldOutBusesPage() {
  const sessionUser = await getCustomSession();
  if (!sessionUser) redirect("/");
  const admin = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { role: true } });
  if (admin?.role !== "SUPER_ADMIN") redirect("/");

  const buses = await prisma.bus.findMany({
    where: { isSoldOut: true },
    orderBy: { busNumber: "asc" },
    include: {
      trips: {
        where: { isActive: true, departureTime: { gt: new Date() } },
        orderBy: { departureTime: "asc" },
        include: {
          route: { select: { source: true, destination: true } },
          seats: { where: { status: "BOOKED" }, select: { id: true } },
          bookings: {
            where: { status: { in: ["CONFIRMED", "BOARDED", "COMPLETED"] }, paymentStatus: "PAID", payment: { is: { status: "PAID" } } },
            select: { totalAmount: true },
          },
        },
      },
    },
  });
  const listings = buses.flatMap((bus) => bus.trips.map((trip) => ({
    busId: bus.id,
    busNumber: bus.busNumber,
    route: `${trip.route.source} → ${trip.route.destination}`,
    departureTime: trip.departureTime.toISOString(),
    seatsSold: trip.seats.length,
    totalSeats: bus.totalSeats,
    revenue: trip.bookings.reduce((sum, booking) => sum + Number(booking.totalAmount), 0),
    tripId: trip.id,
  })));

  return (
    <div className="space-y-6">
      <header className="rounded-2xl bg-gray-950 px-6 py-7 text-white">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-orange-300">Fleet oversight</p>
        <h1 className="mt-2 text-3xl font-bold">Sold-Out Bus Listings</h1>
        <p className="mt-1 text-sm text-gray-300">Listings are removed from public search when their final seat is booked.</p>
      </header>
      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr><th className="px-5 py-3">Bus</th><th className="px-5 py-3">Route</th><th className="px-5 py-3">Departure</th><th className="px-5 py-3">Seats sold</th><th className="px-5 py-3">Revenue</th><th className="px-5 py-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y">
              {listings.map((listing) => (
                <tr key={listing.tripId}>
                  <td className="px-5 py-4"><p className="font-semibold text-gray-950">{listing.busNumber}</p><p className="text-xs text-gray-500">SOLD OUT</p></td>
                  <td className="px-5 py-4 text-gray-700">{listing.route}</td>
                  <td className="px-5 py-4 text-gray-700">{formatDateTime(listing.departureTime)}</td>
                  <td className="px-5 py-4 text-gray-700">{listing.seatsSold} / {listing.totalSeats}</td>
                  <td className="px-5 py-4 font-semibold text-brand-700">₹{listing.revenue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4"><SoldOutActions busId={listing.busId} tripId={listing.tripId} busNumber={listing.busNumber} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {listings.length === 0 && <p className="px-5 py-8 text-center text-sm text-gray-500">No sold-out listings yet.</p>}
      </section>
    </div>
  );
}
