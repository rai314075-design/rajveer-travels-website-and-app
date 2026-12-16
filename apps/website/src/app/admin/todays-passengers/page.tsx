import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import PassengerList from "@/components/admin/PassengerList";

export const dynamic = "force-dynamic";

export default async function TodaysPassengersPage() {
  const session = await getCustomSession();
  const user = session ? await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } }) : null;
  if (!user?.isActive || user.role !== "ADMIN") notFound();
  return <PassengerList endpoint="/api/admin/todays-passengers" canRevealPhone />;
}
