import Link from "next/link";
import { redirect } from "next/navigation";
import { getCustomSession } from "@/lib/session";
import HomeSearchContent from "@/components/HomeSearchContent";
import MyBookingsSection from "@/components/MyBookingsSection";

function TripsSubTabs({ selected }: { selected: "search" | "bookings" }) {
  return <nav aria-label="Trips sections" className="mx-auto mb-5 flex w-full max-w-4xl rounded-full border border-[#EADFD1] bg-[#F4EEE5] p-1">
    <Link href="/trips?tab=search" aria-current={selected === "search" ? "page" : undefined} className={`flex min-h-11 flex-1 items-center justify-center rounded-full px-3 text-center text-sm font-semibold transition ${selected === "search" ? "bg-white text-brand-800 shadow-sm" : "text-[#68645E] hover:text-brand-800"}`}>Book a Bus</Link>
    <Link href="/trips?tab=bookings" aria-current={selected === "bookings" ? "page" : undefined} className={`flex min-h-11 flex-1 items-center justify-center rounded-full px-3 text-center text-sm font-semibold transition ${selected === "bookings" ? "bg-white text-brand-800 shadow-sm" : "text-[#68645E] hover:text-brand-800"}`}>My Bookings</Link>
  </nav>;
}

export default async function TripsPage({ searchParams }: { searchParams?: { tab?: string } }) {
  const selected = searchParams?.tab === "bookings" ? "bookings" : "search";
  if (selected === "bookings") {
    const user = await getCustomSession();
    if (!user) redirect(`/login?message=login_required&returnTo=${encodeURIComponent("/trips?tab=bookings")}`);
    return <section className="mx-auto max-w-4xl px-3 py-5 text-[#242321] sm:px-6 sm:py-8">
      <TripsSubTabs selected="bookings" />
      <h1 className="mb-4 font-serif text-3xl font-bold">My Bookings</h1>
      <MyBookingsSection userId={user.id} />
    </section>;
  }
  return <section className="mx-auto max-w-7xl px-3 pt-5 sm:px-6 sm:pt-8 lg:px-8">
    <TripsSubTabs selected="search" />
    <HomeSearchContent />
  </section>;
}
