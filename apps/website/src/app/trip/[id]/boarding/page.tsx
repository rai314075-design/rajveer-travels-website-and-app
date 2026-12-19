import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { bookingPhoneVerificationHref } from "@/lib/bookingProgress";
import { BoardingStep } from "../TripFlow";

export default async function BoardingPage({ params, searchParams }: { params: { id: string }; searchParams: { seats?: string; source?: string; destination?: string; date?: string } }) {
  const session = await getCustomSession();
  if (!session) {
    const query = new URLSearchParams(Object.entries(searchParams).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    const returnTo = `/trip/${encodeURIComponent(params.id)}/boarding${query.size ? `?${query.toString()}` : ""}`;
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(returnTo)}`);
  }
  const seats = (searchParams.seats ?? "").split(",").filter(Boolean);
  if (!session.phoneVerified && seats.length) {
    const returnParams = new URLSearchParams();
    for (const key of ["source", "destination", "date"] as const) if (searchParams[key]) returnParams.set(key, searchParams[key]!);
    returnParams.set("bookingSeats", seats.join(","));
    redirect(bookingPhoneVerificationHref(`/trip/${encodeURIComponent(params.id)}?${returnParams.toString()}`));
  }
  return <BoardingStep tripId={params.id} seatIds={seats} />;
}
