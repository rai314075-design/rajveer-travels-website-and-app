import { getCustomSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { readRouteStops } from "@/lib/routeStops";
import TravelHeroCarousel from "@/components/TravelHeroCarousel";

export default async function HomePage() {
  const user = await getCustomSession();
  const hindi = (user?.language || "ENGLISH") === "HINDI";
  const today = new Date().toISOString().slice(0, 10);
  const stopsSearchEnabled = process.env.NEXT_PUBLIC_ENABLE_STOPS_SEARCH === "true";
  const routes = await prisma.route.findMany({
    where: { isActive: true, trips: { some: { isActive: true, departureTime: { gt: new Date() }, bus: { isActive: true } } } },
    select: { id: true, source: true, destination: true, distanceKm: true, stops: true, pickupPoint: true, dropPoint: true },
    orderBy: [{ source: "asc" }, { destination: "asc" }],
  });
  const realRoutes = [...new Map(routes.map((route) => {
    const stops = readRouteStops(route.stops, route.source, route.destination, route.distanceKm, route.pickupPoint, route.dropPoint);
    const via = stops.slice(1, -1).map((stop) => stop.name);
    const key = `${route.source.trim().toLocaleLowerCase()}|${route.destination.trim().toLocaleLowerCase()}`;
    return [key, { source: route.source, destination: route.destination, via }];
  })).values()];

  return (
    <main className="min-w-0 bg-[#F8F7F3] pb-12 text-[#242321]">
      <section className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pb-14 sm:pt-8 lg:px-8">
        <div className="rounded-[28px] border border-[#EADFD1] bg-gradient-to-br from-[#FFF9EF] to-[#F4EEE5] p-4 sm:p-7 lg:p-8">
          <div className="grid min-w-0 gap-7 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-8">
            <div className="min-w-0 px-1 py-3 sm:px-3 lg:py-8">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Rajveer Travels · Your journey, made easier</p>
              <h1 className="mt-5 max-w-xl font-serif text-4xl font-bold leading-[1.04] tracking-tight text-[#242321] sm:text-5xl lg:text-6xl">
                {hindi ? "हर सफ़र, आराम से शुरू करें।" : "Good journeys start right here."}
              </h1>
              <p className="mt-5 max-w-lg text-base leading-7 text-[#68645E] sm:text-lg">
                {hindi ? "भारत भर में बसें खोजें, अपनी पसंदीदा सीट चुनें और भरोसे के साथ सफ़र करें।" : "Comfortable rides, trusted operators, and a smoother way to get where you’re going."}
              </p>
              <div className="mt-6 flex flex-wrap gap-2.5 text-xs font-semibold text-[#514C46] sm:mt-8 sm:gap-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#EADFD1] bg-white px-3.5 py-2.5"><span className="h-2 w-2 rounded-full bg-orange-500" />Trusted operators</span>
                <span className="inline-flex items-center gap-2 rounded-full border border-[#EADFD1] bg-white px-3.5 py-2.5"><span className="font-bold text-brand-700">↔</span>Easy booking</span>
              </div>
            </div>
            <TravelHeroCarousel />
          </div>

          <form action="/search" method="GET" className="relative z-10 mx-auto mt-5 grid w-full max-w-6xl gap-3 rounded-2xl border border-[#EADFD1] bg-white p-4 shadow-[0_14px_38px_rgba(80,55,30,0.12)] sm:p-5 lg:-mt-1 lg:grid-cols-[1fr_auto_1fr_1fr_auto] lg:items-center lg:gap-4 lg:rounded-[24px] lg:px-6 lg:py-5">
            {stopsSearchEnabled && <input type="hidden" name="stopsSearch" value="1" />}
            <label className="min-w-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B]">
              {hindi ? "कहाँ से" : "From"}
              <input name="source" placeholder={hindi ? "प्रस्थान शहर" : "Departure city"} required className="mt-1.5 min-h-11 w-full rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none placeholder:font-normal placeholder:text-[#99928A] focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
              <span className="sr-only">Choose departure city</span>
            </label>
            <div className="hidden h-12 w-12 items-center justify-center rounded-full border border-[#F1DCC7] bg-[#FFF7ED] text-lg text-brand-700 lg:flex" aria-hidden="true">↔</div>
            <label className="min-w-0 border-t border-[#EEE8DF] pt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B] lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              {hindi ? "कहाँ तक" : "To"}
              <input name="destination" placeholder={hindi ? "गंतव्य शहर" : "Destination city"} required className="mt-1.5 min-h-11 w-full rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none placeholder:font-normal placeholder:text-[#99928A] focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
              <span className="sr-only">Choose arrival city</span>
            </label>
            <label className="min-w-0 border-t border-[#EEE8DF] pt-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[#88827B] lg:border-l lg:pl-4 lg:pt-0">
              {hindi ? "यात्रा की तारीख" : "Travel date"}
              <input name="date" type="date" min={today} defaultValue={today} required className="mt-1.5 min-h-11 w-full rounded-lg border border-transparent bg-transparent px-0 text-base font-semibold normal-case tracking-normal text-[#242321] outline-none focus:border-orange-200 focus:px-2 focus:ring-2 focus:ring-orange-100" />
            </label>
            <button type="submit" className="inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-brand-600 px-7 text-sm font-bold text-white transition hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">
              {hindi ? "बसें खोजें" : "Find buses"}<span className="text-lg" aria-hidden="true">→</span>
            </button>
          </form>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 px-2 text-sm text-[#68645E] sm:px-4">
          <p><strong className="text-[#242321]">{realRoutes.length}</strong> upcoming routes to explore</p>
          <p className="font-medium">Clear trip details <span className="px-1 text-brand-600">·</span> Secure booking <span className="px-1 text-brand-600">·</span> Helpful support</p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Popular journeys</p><h2 className="mt-2 font-serif text-3xl font-bold text-[#242321]">Start with a familiar route</h2></div>
          <a href="/search" className="inline-flex min-h-11 items-center font-semibold text-brand-700 hover:text-brand-900">Browse all buses <span className="ml-2 text-lg" aria-hidden="true">→</span></a>
        </div>
        <div className="mt-5 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {realRoutes.length ? realRoutes.slice(0, 6).map((route) => <a key={`${route.source}-${route.destination}`} href={`/search?source=${encodeURIComponent(route.source)}&destination=${encodeURIComponent(route.destination)}&date=${today}`} className="group min-w-0 rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-orange-200 hover:shadow-md">
            <p className="break-words font-semibold text-[#242321]">{route.source} <span className="px-1 text-brand-600">→</span> {route.destination}</p>
            {route.via.length > 0 && <p className="mt-2 break-words text-sm text-[#77716A]">via {route.via.join(", ")}</p>}
            <p className="mt-4 text-sm font-semibold text-brand-700 group-hover:text-brand-900">View available buses <span aria-hidden="true">→</span></p>
          </a>) : <p className="col-span-full rounded-2xl border border-dashed border-[#D9D2C8] bg-white p-8 text-center text-sm text-[#77716A]">No upcoming routes are available right now.</p>}
        </div>
      </section>
    </main>
  );
}
