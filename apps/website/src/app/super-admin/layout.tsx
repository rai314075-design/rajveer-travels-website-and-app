import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import AdminLayout from "@/app/admin/layout";

export const dynamic = "force-dynamic";

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (user?.role !== "SUPER_ADMIN" || !user.isActive) notFound();
  return <AdminLayout>{children}</AdminLayout>;
}
