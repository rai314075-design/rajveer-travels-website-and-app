import { notFound, redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import UsersRolesClient from "./UsersRolesClient";

export const dynamic = "force-dynamic";

// The users and roles console is available to the seeded main admin only.
export default async function UsersRolesPage({ searchParams }: { searchParams: { search?: string; role?: string; page?: string; promote?: string } }) {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (user?.role !== "SUPER_ADMIN" || !user.isActive) notFound();
  const initialPromoteRole = searchParams.promote === "ADMIN" || searchParams.promote === "CONDUCTOR" ? searchParams.promote : undefined;
  return <UsersRolesClient initialSearch={searchParams.search ?? ""} initialRole={searchParams.role ?? ""} initialPage={Number(searchParams.page) > 0 ? Number(searchParams.page) : 1} initialPromoteRole={initialPromoteRole} />;
}
