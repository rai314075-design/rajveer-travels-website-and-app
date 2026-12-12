import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import ConductorDashboard from "./ConductorDashboard";

export default async function ConductorDashboardPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login?returnTo=%2Fconductor%2Fdashboard");
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { role: true, isActive: true },
  });
  if (!user?.isActive || (user.role !== "CONDUCTOR" && user.role !== "SUPER_ADMIN")) redirect("/");
  return <ConductorDashboard />;
}
