import { formatDate, formatDateTime, formatTime } from "@/lib/formatDate";
import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const actor = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (actor?.role !== "SUPER_ADMIN" || !actor.isActive) notFound();
  const items = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(items.map((row) => row.actorId))] } }, select: { id: true, name: true, email: true } });
  const actorById = new Map(users.map((user) => [user.id, user]));
  return <main className="space-y-5"><header><h1 className="text-2xl font-bold">Audit log</h1><p className="text-sm text-gray-600">Role, account, bus, and conductor assignment changes.</p></header><div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[800px] text-left text-sm"><thead className="border-b bg-gray-50 text-xs uppercase text-gray-500"><tr><th className="p-3">When</th><th className="p-3">Actor</th><th className="p-3">Action</th><th className="p-3">Target</th><th className="p-3">Change</th></tr></thead><tbody className="divide-y">{items.map((item) => <tr key={item.id}><td className="p-3">{formatDateTime(item.createdAt)}</td><td className="p-3">{actorById.get(item.actorId)?.name ?? "Former user"}<br /><span className="text-xs text-gray-500">{actorById.get(item.actorId)?.email}</span></td><td className="p-3">{item.action}</td><td className="p-3 font-mono text-xs">{item.targetId}</td><td className="p-3 font-mono text-xs">{JSON.stringify({ before: item.before, after: item.after })}</td></tr>)}{items.length === 0 && <tr><td className="p-5 text-center text-gray-500" colSpan={5}>No audited changes yet.</td></tr>}</tbody></table></div></main>;
}
