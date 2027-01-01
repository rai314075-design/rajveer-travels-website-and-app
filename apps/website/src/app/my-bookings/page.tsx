import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import MyBookingsSection from "@/components/MyBookingsSection";

export const dynamic = "force-dynamic";

export default async function MyBookingsPage() {
  const user = await getCustomSession();
  if (!user) redirect(`/login?message=login_required&returnTo=${encodeURIComponent("/my-bookings")}`);
  return <section className="mx-auto max-w-4xl px-3 py-5 text-[#242321] sm:px-6 sm:py-8">
    <h1 className="mb-4 font-serif text-3xl font-bold">My Bookings</h1>
    <MyBookingsSection userId={user.id} />
  </section>;
}
