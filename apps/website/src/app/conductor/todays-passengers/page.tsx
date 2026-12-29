import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCustomSession } from "@/lib/session";
import PassengerList from "@/components/admin/PassengerList";

export const dynamic = "force-dynamic";

export default async function TodaysPassengersPage() {
  const session = await getCustomSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (!user?.isActive || user.role !== "CONDUCTOR") notFound();
  return <PassengerList endpoint="/api/conductor/todays-passengers" canBoard visualVariant="conductor" />;
}
