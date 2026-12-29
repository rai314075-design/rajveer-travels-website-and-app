import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { adminCard, adminPage } from "./adminStyles";

export default async function OperatorDashboard({ ownerId, showRevenue = false, readOnly = false }: { ownerId: string; showRevenue?: boolean; readOnly?: boolean }) {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const [buses, trips, bookings, conductors, revenue, monthRevenue] = await Promise.all([
    prisma.bus.count({ where: { ownerId, isActive: true, deletedAt: null } }),
    prisma.trip.count({ where: { isActive: true, deletedAt: null, bus: { ownerId, deletedAt: null } } }),
    prisma.booking.count({ where: { trip: { bus: { ownerId } } } }),
    prisma.busConductor.findMany({
      where: { bus: { ownerId } },
      distinct: ["conductorId"],
      select: { conductor: { select: { id: true, name: true, email: true } } },
      take: 10,
    }),
    showRevenue ? prisma.payment.aggregate({ where: { status: "PAID", booking: { is: { trip: { bus: { ownerId } } } } }, _sum: { amount: true }, _count: { _all: true } }) : Promise.resolve(null),
    showRevenue ? prisma.payment.aggregate({ where: { status: "PAID", createdAt: { gte: monthStart }, booking: { is: { trip: { bus: { ownerId } } } } }, _sum: { amount: true } }) : Promise.resolve(null),
  ]);
  const cards = [
    ["My Buses", buses, "/admin/buses"],
    ["My Trips", trips, "/admin/trips"],
    ["My Bookings", bookings, "/admin/bookings"],
    ["My Conductors", conductors.length, "/admin/conductors"],
  ] as const;

  return (
    <main className={adminPage}>
      <header className="rounded-[28px] border border-[#EADFD1] bg-gradient-to-br from-[#FFF9EF] to-[#F4EEE5] p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Operator workspace</p>
        <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Your operation</h1>
        <p className="mt-2 text-sm text-[#68645E]">Only buses and trips owned by your account are included.</p>
      </header>
      <section className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {cards.map(([label, count, href]) => (
          readOnly ? <article key={label} className={`${adminCard} flex flex-col justify-between p-4 sm:p-5`}>
            <p className="text-2xl font-bold sm:text-3xl">{count}</p><p className="mt-2 break-words text-sm text-gray-600">{label}</p>
          </article> : <Link key={label} href={href} className={`${adminCard} flex flex-col justify-between p-4 transition hover:border-orange-300 sm:p-5`}>
            <p className="text-2xl font-bold sm:text-3xl">{count}</p><p className="mt-2 break-words text-sm text-gray-600">{label}</p>
          </Link>
        ))}
      </section>
      {showRevenue && <section className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-xl border bg-white p-4 shadow-sm sm:p-5"><p className="text-sm text-gray-500">Total paid revenue</p><p className="mt-1 text-2xl font-bold">₹{Number(revenue?._sum.amount ?? 0).toLocaleString("en-IN")}</p><p className="mt-1 text-xs text-gray-500">{revenue?._count._all ?? 0} paid payments</p></article>
        <article className="rounded-xl border bg-white p-4 shadow-sm sm:p-5"><p className="text-sm text-gray-500">Revenue this month</p><p className="mt-1 text-2xl font-bold">₹{Number(monthRevenue?._sum.amount ?? 0).toLocaleString("en-IN")}</p></article>
      </section>}
      <section className={`${adminCard} p-4 sm:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">My Conductors</h2>
          {!readOnly && <Link href="/admin/conductors" className="text-sm font-medium text-brand-700">Manage assignments</Link>}
        </div>
        <ul className="mt-3 divide-y">
          {conductors.map(({ conductor }) => (
            <li key={conductor.id} className="min-w-0 py-3">
              <p className="break-words font-medium">{conductor.name}</p>
              <p className="break-all text-sm text-gray-500">{conductor.email}</p>
            </li>
          ))}
          {conductors.length === 0 && <li className="py-4 text-sm text-gray-500">No conductors assigned to your buses yet.</li>}
        </ul>
      </section>
    </main>
  );
}
