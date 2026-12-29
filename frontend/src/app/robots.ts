import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo-locations";

// Public marketing + legal pages are crawlable; the signed-in app, auth flows
// and API are not. Disallow paths mirror the protected matcher in middleware.ts.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/feed",
        "/leads",
        "/pipeline",
        "/permits",
        "/settings",
        "/digest",
        "/onboarding",
        "/admin",
        "/api/",
        "/sign-in",
        "/sso-callback",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
