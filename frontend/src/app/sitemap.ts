import type { MetadataRoute } from "next";
import { CITIES, TRADES, SITE_URL, cityTradePath } from "@/lib/seo-locations";

// Regenerated daily so lastModified tracks the most recent data sync/deploy.
export const revalidate = 86400;

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  // Public marketing + legal pages only — nothing behind auth (see robots.ts).
  const staticPaths = ["", "/terms", "/privacy", "/data-limitations", "/rfq", "/tdlr-project-search"];
  const cityTradePaths = CITIES.flatMap((c) => TRADES.map((t) => cityTradePath(c, t)));

  return [...staticPaths, ...cityTradePaths].map((path) => ({
    url: `${SITE_URL}${path || "/"}`,
    lastModified: now,
    changeFrequency: path === "" || path.startsWith("/texas") ? "daily" : "monthly",
    priority: path === "" ? 1 : path.startsWith("/texas") || path === "/tdlr-project-search" ? 0.8 : 0.5,
  }));
}
