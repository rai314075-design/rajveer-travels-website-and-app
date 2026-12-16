import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PaymentWebhookEventsPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const actor = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (actor?.role !== "SUPER_ADMIN" || !actor.isActive) notFound();

  const events = await prisma.paymentWebhookEvent.findMany({
    where: { status: { in: ["FAILED", "DUPLICATE_PAYMENT", "RECEIVED"] } },
    orderBy: { receivedAt: "desc" },
    take: 100,
    select: { gatewayEventId: true, eventType: true, status: true, receivedAt: true, processedAt: true },
  });

  return (
    <section className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-600">Payments</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-950">Webhook events needing attention</h1>
        <p className="mt-2 text-sm text-gray-600">Recent failed, duplicate-payment, and pending events. Raw provider payloads and error details are not displayed.</p>
      </header>
      {events.length === 0 ? (
        <p className="rounded-xl border bg-white p-5 text-sm text-gray-600">No webhook events need attention.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="p-3">Event ID</th><th className="p-3">Type</th><th className="p-3">Status</th><th className="p-3">Received</th><th className="p-3">Processed</th><th className="p-3">Action</th></tr></thead>
            <tbody>{events.map((event) => <tr key={event.gatewayEventId} className="border-t">
              <td className="max-w-56 truncate p-3 font-mono text-xs" title={event.gatewayEventId}>{event.gatewayEventId}</td>
              <td className="p-3">{event.eventType}</td>
              <td className="p-3 font-semibold">{event.status}</td>
              <td className="p-3">{event.receivedAt.toISOString()}</td>
              <td className="p-3">{event.processedAt?.toISOString() ?? "—"}</td>
              <td className="p-3">{event.status === "DUPLICATE_PAYMENT" ? "Refund required" : event.status === "FAILED" ? "Review / reconcile" : "Retry pending"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
