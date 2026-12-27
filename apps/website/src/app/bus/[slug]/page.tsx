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
  return <article className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <nav aria-label="Breadcrumb" className="mb-5 text-sm text-gray-600"><a href="/">Home</a> / <a href="/bus">Bus routes</a> / {from} to {to}</nav>
    <h1 className="text-3xl font-bold text-gray-950">{from} to {to} Bus</h1>
    <p className="mt-3 text-gray-700">{route.source} to {route.destination}{route.distanceKm ? ` · ${route.distanceKm} km route` : ""}</p>
    {trips.length ? <>
      <div className="mt-6 grid gap-4 sm:grid-cols-2"><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Pickup and drop</h2><p className="mt-2 text-sm text-gray-700">Pickup: {fromPoint} · Drop: {toPoint}</p></section><section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Upcoming service</h2><p className="mt-2 text-sm text-gray-700">{trips.length} active {trips.length === 1 ? "bus" : "buses"} from {operators.length} {operators.length === 1 ? "operator" : "operators"}</p>{departureTimes.length > 0 && <p className="mt-1 text-sm text-gray-700">Typical departure times: {departureTimes.join(", ")}</p>}{fromPrice !== null && <p className="mt-1 text-sm text-gray-700">From ₹{fromPrice}</p>}</section></div>
      <section className="mt-7 rounded-xl border bg-white p-5"><h2 className="font-semibold">Ordered stops</h2><ol className="mt-3 space-y-2">{stops.map((stop, index) => <li key={`${stop.order}-${stop.name}`} className="flex gap-3 text-sm"><span className="font-semibold text-brand-700">{index + 1}.</span><span>{stop.name}{stop.point && stop.point !== stop.name ? ` · ${stop.point}` : ""}</span></li>)}</ol></section>
      {amenities.length > 0 && <section className="mt-4 rounded-xl border bg-white p-5"><h2 className="font-semibold">Amenities listed for these buses</h2><p className="mt-2 text-sm text-gray-700">{amenities.join(", ")}</p></section>}
    </> : <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">No buses scheduled right now.</p>}
    <a href={search} className="mt-7 inline-flex min-h-11 items-center rounded-lg bg-orange-600 px-5 font-semibold text-white hover:bg-orange-700">Search buses</a>
  </article>;
}
