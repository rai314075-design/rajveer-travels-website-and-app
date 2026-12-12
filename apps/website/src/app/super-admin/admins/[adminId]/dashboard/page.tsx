import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import OperatorDashboard from "@/app/admin/OperatorDashboard";
import ViewAsAdminDashboard from "./ViewAsAdminDashboard";

export const dynamic = "force-dynamic";

export default async function ViewSecondaryAdminPage({ params, searchParams }: {
  params: { adminId: string };
  searchParams: { tab?: string; search?: string; role?: string; page?: string; back?: string };
}) {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const actor = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (actor?.role !== "SUPER_ADMIN" || !actor.isActive) notFound();

  const admin = await prisma.user.findFirst({ where: { id: params.adminId, role: "ADMIN" }, select: { id: true, name: true, email: true } });
  if (!admin) notFound();

  const backHref = `/admin/users?search=${encodeURIComponent(searchParams.search ?? "")}&role=${encodeURIComponent(searchParams.role ?? "")}&page=${encodeURIComponent(searchParams.page ?? "1")}`;
  await prisma.auditLog.create({
    data: { actorId: session.id, action: "SECONDARY_ADMIN_DASHBOARD_VIEWED", targetId: admin.id, after: { adminName: admin.name } },
  });
  const safeBackHref = searchParams.back?.startsWith("/admin/users?") ? searchParams.back : backHref;
  return <ViewAsAdminDashboard adminId={admin.id} admin={admin} tab={searchParams.tab ?? "overview"} backHref={safeBackHref} overview={<OperatorDashboard ownerId={admin.id} showRevenue readOnly />} />;
}
