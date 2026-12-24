import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import TripDetailsClient from "./TripDetailsClient";

export default async function AssignedTripPage({ params }: { params: { id: string } }) {
  const session = await getCustomSession();
  if (!session) redirect("/login?returnTo=%2Fconductor%2Fmy-trips");
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { role: true, isActive: true } });
  if (!user?.isActive || user.role !== "CONDUCTOR") redirect("/");
  return <TripDetailsClient tripId={params.id} />;
}
