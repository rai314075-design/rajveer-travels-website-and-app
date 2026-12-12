import Link from "next/link";
import { prisma } from "@/lib/prisma";

export default async function OperatorDashboard({ ownerId }: { ownerId: string }) {
  const [buses, trips, bookings, conductors] = await Promise.all([
    prisma.bus.count({ where: { ownerId, isActive: true } }),
    prisma.trip.count({ where: { isActive: true, bus: { ownerId } } }),
    prisma.booking.count({ where: { trip: { bus: { ownerId } } } }),
    prisma.busConductor.findMany({
      where: { bus: { ownerId } },
      distinct: ["conductorId"],
      select: { conductor: { select: { id: true, name: true, email: true } } },
      take: 10,
    }),
  ]);
  const cards = [
    ["My Buses", buses, "/admin/buses"],
    ["My Trips", trips, "/admin/trips"],
    ["My Bookings", bookings, "/admin/bookings"],
    ["My Conductors", conductors.length, "/admin/conductors"],
  ] as const;

  return (
    <main className="min-w-0 space-y-6">
      <header className="rounded-2xl bg-gray-950 p-5 text-white sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-300">Operator workspace</p>
        <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Your operation</h1>
        <p className="mt-2 text-sm text-gray-300">Only buses and trips owned by your account are included.</p>
      </header>
      <section className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {cards.map(([label, count, href]) => (
          <Link key={label} href={href} className="flex min-w-0 flex-col justify-between rounded-xl border bg-white p-4 shadow-sm hover:border-brand-300 sm:p-5">
            <p className="text-2xl font-bold sm:text-3xl">{count}</p>
            <p className="mt-2 break-words text-sm text-gray-600">{label}</p>
          </Link>
        ))}
      </section>
      <section className="min-w-0 rounded-xl border bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">My Conductors</h2>
          <Link href="/admin/conductors" className="text-sm font-medium text-brand-700">Manage assignments</Link>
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
