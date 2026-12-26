import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import MyHistoryClient from "./MyHistoryClient";

export const dynamic = "force-dynamic";

export default async function MyHistoryPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login?returnTo=%2Fconductor%2Fmy-history");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (!user?.isActive || user.role !== "CONDUCTOR") redirect("/");
  return <MyHistoryClient />;
}
