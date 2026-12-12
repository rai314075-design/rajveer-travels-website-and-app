import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import OperatorDashboard from "@/app/admin/OperatorDashboard";

export const dynamic = "force-dynamic";

export default async function SecondaryAdminDashboardPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (user?.role === "SUPER_ADMIN") redirect("/super-admin/dashboard");
  if (user?.role !== "ADMIN" || !user.isActive) notFound();
  return <OperatorDashboard ownerId={session.id} />;
}
