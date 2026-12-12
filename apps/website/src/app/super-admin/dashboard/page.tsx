import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import AdminDashboard from "@/app/admin/MainAdminDashboard";

export const dynamic = "force-dynamic";

export default async function MainAdminDashboardPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (user?.role !== "SUPER_ADMIN" || !user.isActive) notFound();
  return <AdminDashboard />;
}
