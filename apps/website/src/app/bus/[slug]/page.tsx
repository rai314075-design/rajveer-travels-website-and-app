import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { calculateFare } from "@/lib/calculateFare";
import { getPublicRouteData } from "@/lib/publicRoutes";
import { resolvePublicSegment } from "@/lib/publicRouteSegments";
import { getSiteUrl } from "@/lib/siteUrl";
import { titleCasePlace } from "@/lib/titleCase";

export const dynamic = "force-dynamic";
type Props = { params: { slug: string } };
const dateFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
async function getSegment(slug: string) { return resolvePublicSegment(await getPublicRouteData(), slug); }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const segment = await getSegment(params.slug);
  if (!segment) return { title: "Route not found | Rajveer Travels", robots: { index: false, follow: true } };
  const from = titleCasePlace(segment.from); const to = titleCasePlace(segment.to);
  const description = segment.route.trips.length ? `See ${segment.route.trips.length} upcoming bus ${segment.route.trips.length === 1 ? "trip" : "trips"} from ${from} to ${to} on Rajveer Travels, with departure details and available seats.` : `View the route and ordered stops from ${from} to ${to} on Rajveer Travels. No buses are scheduled right now.`;
  const base = getSiteUrl(); const title = `${from} to ${to} Bus - Book Seats | Rajveer Travels`;
  return { title, description, alternates: base ? { canonical: `${base}/bus/${segment.slug}` } : undefined, robots: segment.route.trips.length ? { index: true, follow: true } : { index: false, follow: true }, openGraph: { title, description, type: "website", ...(base ? { url: `${base}/bus/${segment.slug}` } : {}) } };
}

export default async function PublicBusRoutePage({ params }: Props) {
  const segment = await getSegment(params.slug);
  if (!segment) notFound();
  if (params.slug !== segment.slug) permanentRedirect(`/bus/${segment.slug}`);
  const { route, fromIndex, toIndex, fromPoint, toPoint, slug } = segment;
  const from = titleCasePlace(segment.from); const to = titleCasePlace(segment.to);
  const fromOrder = route.orderedStops[fromIndex].order; const toOrder = route.orderedStops[toIndex].order;
  const trips = route.trips;
  const priced = trips.flatMap((trip) => {
    const pickup = trip.bus.routePoints.find((point) => point.order === fromOrder && point.type === "PICKUP");
    const drop = trip.bus.routePoints.find((point) => point.order === toOrder && point.type === "DROP");
    if (!pickup || !drop || Number(drop.distanceFromStartKm) <= Number(pickup.distanceFromStartKm)) return [];
    try { return [calculateFare(trip as never, pickup.id, drop.id, 1).farePerSeat]; } catch { return []; }
  });
  const fromPrice = priced.length ? Math.min(...priced) : null;
  const stops = route.orderedStops.slice(fromIndex, toIndex + 1);
  const base = getSiteUrl();
  const search = `/search?${new URLSearchParams({ source: segment.from, destination: segment.to, stopsSearch: "1" })}`;
  const jsonLd = { "@context": "https://schema.org", "@graph": [
    { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: base || "/" }, { "@type": "ListItem", position: 2, name: "Bus Routes", item: base ? `${base}/bus` : "/bus" }, { "@type": "ListItem", position: 3, name: `${from} to ${to}`, item: base ? `${base}/bus/${slug}` : `/bus/${slug}` }] },
  ] };
  const cityOrStop = (value: string) => titleCasePlace(value);

  return <article className="min-h-[calc(100vh-160px)] min-w-0 bg-[#F8F7F3] px-3 py-5 text-[#242321] sm:px-6 sm:py-10">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <div className="mx-auto max-w-4xl min-w-0">
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-sm text-[#77716A]"><a className="rounded-full px-2 py-1 hover:bg-white" href="/">Home</a><span aria-hidden="true">/</span><a className="rounded-full px-2 py-1 hover:bg-white" href="/bus">Bus Routes</a><span aria-hidden="true">/</span><span className="break-words font-medium text-[#514A43]">{from} to {to}</span></nav>
      <header className="rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-7"><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Bus Route</p><h1 className="mt-2 break-words font-serif text-3xl font-bold leading-tight text-[#242321] sm:text-4xl">{from} to {to} Bus</h1><p className="mt-3 text-sm leading-6 text-[#68645E]">{titleCasePlace(route.source)} to {titleCasePlace(route.destination)}{route.distanceKm ? ` · ${route.distanceKm} km route` : ""}</p></header>
      {trips.length ? <>
        <section className="mt-4 rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5"><h2 className="font-serif text-xl font-bold">Upcoming Trips</h2><div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          {trips.map((trip) => <article key={trip.id} className="min-w-0 rounded-xl border border-[#EAE5DD] bg-[#FFFEFC] p-4">
            <h3 className="break-words font-semibold">{from} <span className="text-brand-700">→</span> {to}</h3>
            <dl className="mt-3 grid min-w-0 grid-cols-1 gap-y-2 text-sm sm:grid-cols-2 sm:gap-x-3">
              {trip.departureTime && <div><dt className="text-xs text-[#77716A]">Departure</dt><dd>{dateFormat.format(new Date(trip.departureTime))} · {timeFormat.format(new Date(trip.departureTime))}</dd></div>}
              {trip.arrivalTime && <div><dt className="text-xs text-[#77716A]">Arrival</dt><dd>{timeFormat.format(new Date(trip.arrivalTime))}</dd></div>}
              {route.durationMins > 0 && <div><dt className="text-xs text-[#77716A]">Duration</dt><dd>{Math.floor(route.durationMins / 60) ? `${Math.floor(route.durationMins / 60)} hr ` : ""}{route.durationMins % 60 ? `${route.durationMins % 60} min` : ""}</dd></div>}
              {trip.bus.type && <div><dt className="text-xs text-[#77716A]">Bus type</dt><dd>{trip.bus.type.replaceAll("_", " ")}</dd></div>}
              {trip.bus.operator?.trim() && <div><dt className="text-xs text-[#77716A]">Operator</dt><dd className="break-words">{trip.bus.operator}</dd></div>}
              <div><dt className="text-xs text-[#77716A]">Available seats</dt><dd>{trip.seats.length}</dd></div>
            </dl>
          </article>)}
        </div></section>
        <div className="mt-4 grid gap-4 sm:grid-cols-2"><section className="rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5"><h2 className="font-serif text-xl font-bold">Pickup and Drop</h2><p className="mt-3 break-words rounded-xl bg-[#FBF8F3] p-3 text-sm leading-6">Pickup: {cityOrStop(fromPoint)}<br />Drop: {cityOrStop(toPoint)}</p></section><section className="rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5"><h2 className="font-serif text-xl font-bold">Upcoming Service</h2><p className="mt-3 text-sm leading-6 text-[#68645E]">{trips.length} active {trips.length === 1 ? "bus" : "buses"}</p>{fromPrice !== null && <p className="mt-3 inline-flex rounded-full bg-[#FFF4E8] px-3 py-2 text-sm font-bold text-brand-800">From ₹{fromPrice}</p>}</section></div>
        <section className="mt-4 rounded-2xl border border-[#EAE5DD] bg-white p-4 shadow-sm sm:p-5"><h2 className="font-serif text-xl font-bold">Ordered Stops</h2><ol className="mt-4">{stops.map((stop, index) => <li key={`${stop.order}-${stop.name}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0"><span className="flex flex-col items-center"><span className="mt-1 h-3 w-3 rounded-full bg-brand-600" />{index < stops.length - 1 && <span className="mt-1 w-px flex-1 bg-[#EAE5DD]" />}</span><span className="min-w-0 break-words text-sm leading-6 text-[#514A43]">{cityOrStop(stop.name)}{stop.point !== stop.name ? ` · ${cityOrStop(stop.point)}` : ""}</span></li>)}</ol></section>
      </> : <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">No buses scheduled right now.</p>}
      <a href={search} className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-600 px-6 font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 sm:w-auto">Search Buses <span aria-hidden="true">→</span></a>
    </div>
  </article>;
}
