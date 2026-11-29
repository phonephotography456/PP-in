import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  poweredByHeader: false,
  // Dev only: Supabase Auth redirects to 127.0.0.1 (supabase/config.toml site_url); without this the dev server
  // blocks its JS for that host and the page never becomes interactive.
  allowedDevOrigins: ["127.0.0.1"],
  // Only our own storage may go through the image optimizer (full-width hero/banner images, see components/Photo.tsx).
  images: {
    remotePatterns: process.env.R2_PUBLIC_URL ? [new URL(`${process.env.R2_PUBLIC_URL.replace(/\/+$/, "")}/**`)] : [],
  },
  // Public image base URL (not a secret: every image URL contains it), inlined so client components such as the photo
  // gallery can tell our own images apart and send them through the optimizer too. Credentials stay server-only.
  env: { R2_PUBLIC_URL: process.env.R2_PUBLIC_URL ?? "" },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        // Pre-launch / staging: keep the whole site out of search results until ALLOW_INDEXING=true at build time.
        ...(process.env.ALLOW_INDEXING === "true" ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
      ],
    }];
  },
  // Tailwind CSS (~10 KB gzipped) is inlined into the HTML: no render-blocking stylesheet request before first paint,
  // which is the main mobile LCP cost for first-time (search) visitors. Trade-off: CSS is not cached across pages.
  experimental: { inlineCss: true },
  cacheComponents: true,
  // Public pages: served from memory for up to an hour, dropped after a day. Admin/photographer writes
  // invalidate the "public" tag immediately, so the long lifetime never shows stale approved data.
  cacheLife: { public: { stale: 300, revalidate: 3600, expire: 86400 } },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
