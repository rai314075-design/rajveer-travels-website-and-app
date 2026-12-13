import { BoardingStep } from "../TripFlow";

export default function BoardingPage({ params, searchParams }: { params: { id: string }; searchParams: { seats?: string } }) {
  const seats = (searchParams.seats ?? "").split(",").filter(Boolean);
  return <BoardingStep tripId={params.id} seatIds={seats} />;
}
