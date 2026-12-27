import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import { safeReturnTo } from "@/lib/safeReturnTo";
import SelectBusSeatsClient from "./SelectBusSeatsClient";

export default async function SelectBusSeatsPage({ params }: { params: { slug: string } }) {
  const session = await getCustomSession();
  if (!session) {
    const returnTo = safeReturnTo(`/bus/${encodeURIComponent(params.slug)}/select-seats`);
    redirect(`/login?message=login_required&returnTo=${encodeURIComponent(returnTo)}`);
  }

  return <SelectBusSeatsClient params={params} />;
}
