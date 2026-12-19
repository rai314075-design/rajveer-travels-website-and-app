import { redirect } from "next/navigation";
import { PassengerDetailsStep } from "../TripFlow";
import { getCustomSession } from "@/lib/session";
import { bookingPhoneVerificationHref } from "@/lib/bookingProgress";

export default async function PassengerDetailsPage({ params, searchParams }: { params: { id: string }; searchParams: { seats?: string; pickupId?: string; dropId?: string; source?: string; destination?: string; date?: string } }) {
  const session = await getCustomSession();
  if (!session) {
    const query = new URLSearchParams(Object.entries(searchParams).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    const returnTo = `/trip/${encodeURIComponent(params.id)}/passengers${query.size ? `?${query.toString()}` : ""}`;
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(returnTo)}`);
  }
  const seats = (searchParams.seats ?? "").split(",").filter(Boolean);
  if (!seats.length || !searchParams.pickupId || !searchParams.dropId) redirect(`/trip/${encodeURIComponent(params.id)}`);
  if (!session.phoneVerified) {
    const returnParams = new URLSearchParams();
    for (const key of ["source", "destination", "date"] as const) if (searchParams[key]) returnParams.set(key, searchParams[key]!);
    returnParams.set("bookingSeats", seats.join(","));
    redirect(bookingPhoneVerificationHref(`/trip/${encodeURIComponent(params.id)}?${returnParams.toString()}`));
  }
  return <PassengerDetailsStep tripId={params.id} seatIds={seats} pickupId={searchParams.pickupId} dropId={searchParams.dropId} accountEmail={session.email ?? ""} />;
}
