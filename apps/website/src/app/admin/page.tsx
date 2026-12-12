import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (!user?.isActive) notFound();
  if (user.role === "SUPER_ADMIN") redirect("/super-admin/dashboard");
  if (user.role === "ADMIN") redirect("/admin/dashboard");
  notFound();
}
