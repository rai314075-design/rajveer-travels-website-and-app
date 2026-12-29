import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { calculateFare } from "@/lib/calculateFare";
import { getPublicRouteData } from "@/lib/publicRoutes";
import { resolvePublicSegment } from "@/lib/publicRouteSegments";
import { getSiteUrl } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";

type Props = { params: { slug: string } };

async function getSegment(slug: string) {
  const routes = await getPublicRouteData();
  return resolvePublicSegment(routes, slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const segment = await getSegment(params.slug);
  if (!segment) return { title: "Route not found | Rajveer Travels", robots: { index: false, follow: true } };
  const { route, from, to, slug } = segment;
  const trips = route.trips;
  const description = trips.length ? `See ${trips.length} upcoming active bus ${trips.length === 1 ? "trip" : "trips"} from ${from} to ${to} on Rajveer Travels, with route stops and available pickup and drop details.` : `View the route and ordered stops from ${from} to ${to} on Rajveer Travels. No buses are scheduled right now.`;
  const base = getSiteUrl();
  return { title: `${from} to ${to} Bus - Book Seats | Rajveer Travels`, description,
    alternates: base ? { canonical: `${base}/bus/${slug}` } : undefined,
    robots: trips.length ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { title: `${from} to ${to} Bus - Book Seats | Rajveer Travels`, description, type: "website", ...(base ? { url: `${base}/bus/${slug}` } : {}) } };
}

export default async function PublicBusRoutePage({ params }: Props) {
  const segment = await getSegment(params.slug);
  if (!segment) notFound();
  if (params.slug !== segment.slug) permanentRedirect(`/bus/${segment.slug}`);
  const { route, from, to, fromIndex, toIndex, fromPoint, toPoint, slug } = segment;
  const fromOrder = route.orderedStops[fromIndex].order; const toOrder = route.orderedStops[toIndex].order;
  const trips = route.trips;
  const operators = [...new Set(trips.map((trip) => trip.bus.operator))];
  const priced = trips.flatMap((trip) => {
    const pickup = trip.bus.routePoints.find((point) => point.order === fromOrder && point.type === "PICKUP");
    const drop = trip.bus.routePoints.find((point) => point.order === toOrder && point.type === "DROP");
    if (!pickup || !drop || Number(drop.distanceFromStartKm) <= Number(pickup.distanceFromStartKm)) return [];
    try { return [calculateFare(trip as never, pickup.id, drop.id, 1).farePerSeat]; } catch { return []; }
  });
  const fromPrice = priced.length ? Math.min(...priced) : null;
  const departureTimes = [...new Set(trips.flatMap((trip) => {
    const point = trip.bus.routePoints.find((candidate) => candidate.order === fromOrder && candidate.type === "PICKUP");
    return point?.time ? [point.time] : [];
  }))].sort();
  const amenities = [...new Set(trips.flatMap((trip) => [...trip.bus.amenities, ...(trip.bus.hasWifi ? ["Wi-Fi"] : []), ...(trip.bus.hasChargingPoints ? ["Charging points"] : [])]))];
  const stops = route.orderedStops.slice(fromIndex, toIndex + 1);
  const base = getSiteUrl();
  const search = `/search?${new URLSearchParams({ source: from, destination: to, stopsSearch: "1" })}`;
  const jsonLd = {
    "@context": "https://schema.org", "@graph": [
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: base || "/" }, { "@type": "ListItem", position: 2, name: "Bus routes", item: base ? `${base}/bus` : "/bus" }, { "@type": "ListItem", position: 3, name: `${from} to ${to}`, item: base ? `${base}/bus/${slug}` : `/bus/${slug}` }] },
      ...trips.slice(0, 1).map((trip) => ({ "@type": "BusTrip", ...(trip.departureTime ? { departureTime: trip.departureTime } : {}), ...(trip.arrivalTime ? { arrivalTime: trip.arrivalTime } : {}), provider: { "@type": "Organization", name: trip.bus.operator }, departureBusStop: { "@type": "BusStop", name: fromPoint }, arrivalBusStop: { "@type": "BusStop", name: toPoint } })),
    ],
  };
  return <article className="min-h-[calc(100vh-160px)] bg-[#F8F7F3] px-4 py-8 text-[#242321] sm:px-6 sm:py-10">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <div className="mx-auto max-w-4xl">
    <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-sm text-[#77716A]"><a className="rounded-full px-2 py-1 hover:bg-white hover:text-brand-800" href="/">Home</a><span aria-hidden="true">/</span><a className="rounded-full px-2 py-1 hover:bg-white hover:text-brand-800" href="/bus">Bus routes</a><span aria-hidden="true">/</span><span className="font-medium text-[#514A43]">{from} to {to}</span></nav>
    <header className="rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm sm:p-7"><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Rajveer Travels · Bus route</p><h1 className="mt-2 font-serif text-3xl font-bold leading-tight text-[#242321] sm:text-4xl">{from} to {to} Bus</h1><p className="mt-3 text-sm leading-6 text-[#68645E]">{route.source} to {route.destination}{route.distanceKm ? ` · ${route.distanceKm} km route` : ""}</p></header>
    {trips.length ? <>
      <div className="mt-4 grid gap-4 sm:grid-cols-2"><section className="rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm"><h2 className="font-serif text-xl font-bold text-[#242321]">Pickup and drop</h2><p className="mt-3 rounded-xl bg-[#FBF8F3] p-3 text-sm leading-6 text-[#514A43]">Pickup: {fromPoint}<br />Drop: {toPoint}</p></section><section className="rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm"><h2 className="font-serif text-xl font-bold text-[#242321]">Upcoming service</h2><p className="mt-3 text-sm leading-6 text-[#68645E]">{trips.length} active {trips.length === 1 ? "bus" : "buses"} from {operators.length} {operators.length === 1 ? "operator" : "operators"}</p>{departureTimes.length > 0 && <p className="mt-2 text-sm leading-6 text-[#68645E]">Typical departure times: {departureTimes.join(", ")}</p>}{fromPrice !== null && <p className="mt-3 inline-flex rounded-full bg-[#FFF4E8] px-3 py-2 text-sm font-bold text-brand-800">From ₹{fromPrice}</p>}</section></div>
      <section className="mt-4 rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm"><h2 className="font-serif text-xl font-bold text-[#242321]">Ordered stops</h2><ol className="mt-4">{stops.map((stop, index) => <li key={`${stop.order}-${stop.name}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0"><span className="flex flex-col items-center"><span className="mt-1 h-3 w-3 rounded-full bg-brand-600" />{index < stops.length - 1 && <span className="mt-1 w-px flex-1 bg-[#EAE5DD]" />}</span><span className="min-w-0 break-words text-sm leading-6 text-[#514A43]">{stop.name}{stop.point && stop.point !== stop.name ? ` · ${stop.point}` : ""}</span></li>)}</ol></section>
      {amenities.length > 0 && <section className="mt-4 rounded-2xl border border-[#EAE5DD] bg-white p-5 shadow-sm"><h2 className="font-serif text-xl font-bold text-[#242321]">Amenities listed for these buses</h2><ul className="mt-3 flex flex-wrap gap-2">{amenities.map((amenity) => <li key={amenity} className="rounded-full border border-[#EADFD1] bg-[#FBF8F3] px-3 py-2 text-sm font-medium text-[#514A43]">{amenity}</li>)}</ul></section>}
    </> : <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">No buses scheduled right now.</p>}
    <a href={search} className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-600 px-6 font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">Search buses <span aria-hidden="true">→</span></a>
    </div>
  </article>;
}
