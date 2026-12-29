import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { getPublicRouteData } from "@/lib/publicRoutes";
import { allPublicSegments } from "@/lib/publicRouteSegments";
import { getSiteUrl } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";
const getCachedRouteSlugs = unstable_cache(async () => allPublicSegments(await getPublicRouteData()).filter((segment) => segment.route.trips.length > 0).map((segment) => segment.slug), ["sitemap-bus-routes-v1"], { revalidate: 3600 });

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  if (!siteUrl) return [];
  const lastModified = new Date();
  const pages: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/bus`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/about`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/contact`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${siteUrl}/support`, lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/terms`, lastModified, changeFrequency: "yearly", priority: 0.4 },
    { url: `${siteUrl}/privacy-policy`, lastModified, changeFrequency: "yearly", priority: 0.4 },
    { url: `${siteUrl}/refund-policy`, lastModified, changeFrequency: "yearly", priority: 0.4 },
  ];
  const slugs = await getCachedRouteSlugs();
  return [...pages, ...slugs.map((slug) => ({ url: `${siteUrl}/bus/${slug}`, lastModified, changeFrequency: "daily" as const, priority: 0.8 }))];
}
