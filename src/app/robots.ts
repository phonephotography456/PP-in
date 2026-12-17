import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

const BLOCKED = ["/admin", "/photographer/", "/reviewer/", "/login", "/api/"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // /og/ = generated share cards (costly to render). Blocked for Google only: Facebook's crawler obeys robots.txt and needs them.
      // A crawler follows only its most specific group, so the shared paths are repeated here.
      { userAgent: ["Googlebot", "Googlebot-Image"], allow: "/", disallow: [...BLOCKED, "/og/"] },
      { userAgent: "*", allow: "/", disallow: BLOCKED },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
