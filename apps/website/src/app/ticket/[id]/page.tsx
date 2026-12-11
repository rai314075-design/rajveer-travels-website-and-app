import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import TicketPage from "./TicketPage";

export default async function TicketRoute({ params }: { params: { id: string } }) {
  const user = await getCustomSession();
  if (!user) redirect("/login");
  return <TicketPage bookingId={params.id} />;
}
