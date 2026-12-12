import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import UsersRolesClient from "./UsersRolesClient";

export const dynamic = "force-dynamic";

// The users and roles console is available to the seeded main admin only.
export default async function UsersRolesPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (user?.role !== "SUPER_ADMIN" || !user.isActive) notFound();
  return <UsersRolesClient />;
}
