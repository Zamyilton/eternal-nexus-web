import type { MetadataRoute } from "next";
import { SITE_INFO, siteUrl } from "@/lib/siteInfo";

// sitemap.xml for eternalnexus.app: the public pages (the game itself, /play, isn't indexed).

export default function sitemap(): MetadataRoute.Sitemap {
  const legal = new Date(`${SITE_INFO.lastUpdated}T00:00:00Z`);
  return [
    { url: siteUrl("/"), changeFrequency: "weekly", priority: 1 },
    { url: siteUrl("/store"), changeFrequency: "monthly", priority: 0.8 },
    { url: siteUrl("/leaderboards"), changeFrequency: "hourly", priority: 0.7 },
    { url: siteUrl("/contact"), changeFrequency: "yearly", priority: 0.4 },
    { url: siteUrl("/terms"), lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: siteUrl("/privacy"), lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: siteUrl("/refunds"), lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
  ];
}
