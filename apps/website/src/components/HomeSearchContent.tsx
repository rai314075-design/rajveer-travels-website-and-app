import { getCustomSession } from "@/lib/session";
import { getPublicRouteData } from "@/lib/publicRoutes";
import TravelHeroCarousel from "@/components/TravelHeroCarousel";
import PlaceAutocomplete from "@/components/PlaceAutocomplete";
import { routeSlug } from "@/lib/placeMatching";
import { calculateFullRouteFare } from "@/lib/calculateFare";
import { formatDateInput } from "@/lib/formatDate";
import { titleCasePlace } from "@/lib/titleCase";

const dateFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const timeFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

export default async function HomeSearchContent() {
  const user = await getCustomSession();
  const hindi = (user?.language || "ENGLISH") === "HINDI";
  const today = formatDateInput(new Date());
  const stopsSearchEnabled = process.env.NEXT_PUBLIC_ENABLE_STOPS_SEARCH === "true";
  const routes = await getPublicRouteData().catch(() => {
    console.error("Home page route lookup failed; rendering without route data.");
    return [];
  });
  const realRoutes = [...new Map(routes.filter((route) => route.trips.length).map((route) => {
    const via = route.orderedStops.slice(1, -1).map((stop) => titleCasePlace(stop.name));
    const trip = [...route.trips].sort((a, b) => a.departureTime.localeCompare(b.departureTime))[0];
    return [`${route.source.trim().toLocaleLowerCase()}|${route.destination.trim().toLocaleLowerCase()}`, { source: titleCasePlace(route.source), destination: titleCasePlace(route.destination), via, departure: trip.departureTime, fare: calculateFullRouteFare(trip) }];
  })).values()];

  return (
    <main className="min-w-0 bg-[#F8F7F3] pb-12 text-[#242321]">
      <section className="mx-auto max-w-7xl px-3 pb-8 pt-4 sm:px-6 sm:pb-14 sm:pt-8 lg:px-8">
        <div className="rounded-[28px] border border-[#EADFD1] bg-gradient-to-br from-[#FFF9EF] to-[#F4EEE5] p-3 sm:p-7 lg:p-8">
          <TravelHeroCarousel />
          <form action="/search" method="GET" className="relative z-10 mx-auto mt-4 grid w-full max-w-6xl gap-2 rounded-2xl border border-[#EADFD1] bg-white p-3 shadow-[0_14px_38px_rgba(80,55,30,0.12)] sm:mt-5 sm:gap-3 sm:p-5 lg:-mt-1 lg:grid-cols-[1fr_auto_1fr_1fr_auto] lg:items-center lg:gap-4 lg:rounded-[24px] lg:px-6 lg:py-5">
            {stopsSearchEnabled && <input type="hidden" name="stopsSearch" value="1" />}
            <label className="min-w-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B]">
              {hindi ? "कहाँ से" : "From"}
              <PlaceAutocomplete name="source" typeName="fromType" label="Choose departure city or pickup point" placeholder={hindi ? "प्रस्थान शहर या पिकअप पॉइंट" : "Departure city or pickup point"} required className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none placeholder:font-normal placeholder:text-[#99928A] focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
            </label>
            <label className="min-w-0 border-t border-[#EEE8DF] pt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B] lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              {hindi ? "कहाँ तक" : "To"}
              <PlaceAutocomplete name="destination" typeName="toType" label="Choose destination city or drop point" placeholder={hindi ? "गंतव्य शहर या ड्रॉप पॉइंट" : "Destination city or drop point"} required className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none placeholder:font-normal placeholder:text-[#99928A] focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
            </label>
            <label className="min-w-0 border-t border-[#EEE8DF] pt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B] lg:border-l lg:pl-4 lg:pt-0">
              {hindi ? "यात्रा की तारीख" : "Travel date"}
              <input name="date" type="date" min={today} defaultValue={today} required className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
            </label>
              <button type="submit" className="inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 lg:w-auto"><span className="md:hidden">{hindi ? "बसें खोजें" : "Book a Bus"}</span><span className="hidden md:inline">{hindi ? "बसें खोजें" : "Find buses"}</span></button>
          </form>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-sm text-[#68645E] sm:px-5">
            <a className="underline decoration-[#B8A58E] underline-offset-2" href="tel:+917065338005">Support: +91 7065338005</a>
            <a className="break-all underline decoration-[#B8A58E] underline-offset-2" href="mailto:rair80322@gmail.com">rair80322@gmail.com</a>
            <a className="underline decoration-[#B8A58E] underline-offset-2" href="/refund-policy">Refund policy</a>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-10 lg:px-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Popular routes</p><h2 className="mt-2 font-serif text-2xl font-bold text-[#242321] sm:text-3xl">Start with a familiar route</h2></div>
          <a href="/bus" className="inline-flex min-h-11 items-center font-semibold text-brand-700 hover:text-brand-900">Browse all routes <span className="ml-2 text-lg" aria-hidden="true">→</span></a>
        </div>
        <div className="mt-4 grid min-w-0 gap-3 sm:mt-5 sm:grid-cols-2 lg:grid-cols-3">
          {realRoutes.length ? realRoutes.slice(0, 6).map((route) => <a key={`${route.source}-${route.destination}`} href={`/bus/${routeSlug(route.source, route.destination)}`} className="group min-w-0 rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm transition hover:border-orange-200 hover:shadow-md sm:p-5">
            <p className="break-words font-semibold text-[#242321]">{route.source} <span className="px-1 text-brand-600">→</span> {route.destination}</p>
            {route.via.length > 0 && <p className="mt-2 break-words text-sm text-[#77716A]">via {route.via.join(", ")}</p>}
            <p className="mt-3 text-sm text-[#514A43]">Next departure: {dateFormat.format(new Date(route.departure))} · {timeFormat.format(new Date(route.departure))}</p>
            <p className="mt-1 text-sm font-semibold text-brand-700">Starting at ₹{route.fare}</p>
          </a>) : <p className="col-span-full rounded-2xl border border-dashed border-[#D9D2C8] bg-white p-6 text-center text-sm text-[#77716A]">No upcoming routes are available right now.</p>}
        </div>
      </section>
    </main>
  );
}
