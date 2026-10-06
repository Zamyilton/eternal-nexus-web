import type { MetadataRoute } from "next";
import { SITE_INFO, siteUrl } from "@/lib/siteInfo";

// robots.txt for eternalnexus.app. The game screens (/play/…) are for players, not search results.

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/play/"] },
    sitemap: siteUrl("/sitemap.xml"),
    host: SITE_INFO.url,
  };
}
