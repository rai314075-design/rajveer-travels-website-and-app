import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/siteUrl";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: { userAgent: "*", allow: ["/", "/bus", "/bus/*"], disallow: ["/api/", "/admin/", "/conductor/", "/profile/", "/payment/", "/trip/", "/ticket/"] },
    ...(siteUrl ? { sitemap: `${siteUrl}/sitemap.xml` } : {}),
  };
}
