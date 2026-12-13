import { redirect } from "next/navigation";
import { PassengerDetailsStep } from "../TripFlow";
import { getCustomSession } from "@/lib/session";

export default async function PassengerDetailsPage({ params, searchParams }: { params: { id: string }; searchParams: { seats?: string; pickupId?: string; dropId?: string } }) {
  const session = await getCustomSession();
  if (!session) redirect(`/login?returnTo=${encodeURIComponent(`/trip/${params.id}/boarding`)}`);
  const seats = (searchParams.seats ?? "").split(",").filter(Boolean);
  if (!seats.length || !searchParams.pickupId || !searchParams.dropId) redirect(`/trip/${encodeURIComponent(params.id)}`);
  return <PassengerDetailsStep tripId={params.id} seatIds={seats} pickupId={searchParams.pickupId} dropId={searchParams.dropId} accountEmail={session.email ?? ""} />;
}
