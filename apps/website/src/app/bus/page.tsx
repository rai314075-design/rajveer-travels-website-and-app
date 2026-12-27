import type { Metadata } from "next";
import { getPublicRouteData } from "@/lib/publicRoutes";
import { allPublicSegments } from "@/lib/publicRouteSegments";
import { getSiteUrl } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";
const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: "Bus Routes | Rajveer Travels",
  description: "Browse bus routes and upcoming active services on Rajveer Travels.",
  alternates: siteUrl ? { canonical: `${siteUrl}/bus` } : undefined,
};

export default async function BusRoutesPage() {
  const segments = allPublicSegments(await getPublicRouteData());
  return <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
    <nav aria-label="Breadcrumb" className="mb-5 text-sm text-gray-600"><a href="/">Home</a> / Bus routes</nav>
    <h1 className="text-3xl font-bold text-gray-950">Browse bus routes</h1>
    <p className="mt-2 text-gray-700">Routes from active route data.</p>
    <ul className="mt-6 grid gap-3 sm:grid-cols-2">{segments.map((segment) => <li key={`${segment.route.id}-${segment.fromIndex}-${segment.toIndex}`}><a className="block rounded-xl border bg-white p-4 font-semibold text-gray-900 hover:border-orange-300 hover:text-orange-700" href={`/bus/${segment.slug}`}>{segment.from} to {segment.to} Bus</a></li>)}</ul>
    {!segments.length && <p className="mt-6 rounded-xl border border-dashed p-6 text-gray-600">No upcoming routes are available right now.</p>}
  </section>;
}
