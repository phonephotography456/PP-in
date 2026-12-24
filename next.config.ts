import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { CACHE_LIFE } from "./src/lib/cache-life";
import { PRIVATE_SOURCES, edgeHeaderRules } from "./src/lib/edge-cache";
import { exposedSecrets } from "./src/lib/env";

// Fail the build before a server secret is baked into the browser bundle. Names only, never values.
const exposed = exposedSecrets(process.env);
if (exposed.length) throw new Error(`Server secrets exposed to the browser: ${exposed.join(", ")}`);

// Content Security Policy. Nonces need every page rendered per request, which Cache Components / PPR rules out, and
// Next streams inline scripts, so script-src needs 'unsafe-inline'. Enforced now: only directives that cannot break a
// page or a Tag Manager tag. The full resource policy is Report-Only until it has been checked against production.
const r2Origin = process.env.R2_PUBLIC_URL ? new URL(process.env.R2_PUBLIC_URL).origin : "";
// Browser error reports go straight to Sentry's ingest host, taken from the DSN.
const sentryOrigin = process.env.NEXT_PUBLIC_SENTRY_DSN ? new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin : "";
const cspEnforced = ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"];
const cspReportOnly = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://www.googletagmanager.com${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${r2Origin} https://lh3.googleusercontent.com https://www.googletagmanager.com https://*.google-analytics.com`,
  "font-src 'self'",
  "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com" + (sentryOrigin && ` ${sentryOrigin}`),
  "frame-src https://www.youtube-nocookie.com https://www.googletagmanager.com",
  ...cspEnforced,
  "report-uri /api/csp-report",
];

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  poweredByHeader: false,
  // Dev only: Supabase Auth redirects to 127.0.0.1 (supabase/config.toml site_url); without this the dev server
  // blocks its JS for that host and the page never becomes interactive.
  allowedDevOrigins: ["127.0.0.1"],
  // Only our own storage may go through the image optimizer (full-width hero/banner images, see components/Photo.tsx).
  // Widths stop at 1600 (default goes to 3840: a 1920px screen got an 84 KB banner). Upload URLs are uuid-named, so a
  // transformed image never changes: cache it for a year instead of the default 4 hours.
  images: {
    // imageSizes: small slots (80px logos) only need 1x/2x/3x; the default 8 widths (16..384) bloated every <img> srcSet.
    deviceSizes: [640, 828, 1080, 1600],
    imageSizes: [96, 256],
    minimumCacheTTL: 31536000,
    remotePatterns: process.env.R2_PUBLIC_URL ? [new URL(`${process.env.R2_PUBLIC_URL.replace(/\/+$/, "")}/**`)] : [],
  },
  // Public image base URL (not a secret: every image URL contains it), inlined so client components such as the photo
  // gallery can tell our own images apart and send them through the optimizer too. Credentials stay server-only.
  // GTM_ID is inlined too: pages revalidate at run time, where a build-only value would be missing.
  env: { R2_PUBLIC_URL: process.env.R2_PUBLIC_URL ?? "", GTM_ID: process.env.GTM_ID ?? "" },
  // The public listing and profile pages moved from /photographers/... to /phone-photographers/...: old links, bookmarks
  // and indexed URLs redirect permanently (query string kept). ':path*' also matches the bare /photographers.
  async redirects() {
    return [{ source: "/photographers/:path*", destination: "/phone-photographers/:path*", permanent: true }];
  },
  async headers() {
    return [
      ...edgeHeaderRules(),
      // Session-dependent areas and auth routes: no shared cache may ever keep them (also covers their static login pages).
      ...PRIVATE_SOURCES.map((source) => ({ source, headers: [{ key: "Cache-Control", value: "private, no-store" }] })),
      // Crawlers must never index these, whatever the page or route handler renders (a header also covers JSON and redirects).
      ...[...PRIVATE_SOURCES, "/api/:path*"].map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] })),
      {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: cspEnforced.join("; ") },
        { key: "Content-Security-Policy-Report-Only", value: cspReportOnly.join("; ") },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        // Only the production build is indexed: Vercel's production deployment, or ALLOW_INDEXING=true (Docker builds).
        // Preview and local builds keep the whole site out of search results.
        ...(process.env.VERCEL_ENV === "production" || process.env.ALLOW_INDEXING === "true" ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
      ],
    }];
  },
  // CSS is a normal cached stylesheet (13 KB gzipped, immutable). It was inlined (inlineCss) before, but Next then repeated
  // the 73 KB stylesheet four times in every page's HTML: measured on a production build, a listing page was 93 KB
  // gzipped with it and 40 KB without, and a profile page 80 KB vs 27 KB, and the saving repeats on every navigation.
  // staleTimes: the browser reuses a visited page for 10 min (public pages 30 min), so going back and forth is instant
  // with no skeleton and no request. Server data is already cached up to an hour.
  // Saving anything calls revalidatePath, which drops this client cache at once, so edits never show stale.
  // The build renders every public page against the live database: render fewer at once (default 8 per worker) so it
  // does not starve the running site, and retry a page whose query timed out instead of failing the build.
  experimental: { staleTimes: { dynamic: 600, static: 1800 }, staticGenerationMaxConcurrency: 2, staticGenerationRetryCount: 2 },
  // Drop Sentry's debug logging and (browser-unused) tracing code from the bundles where the bundler can.
  compiler: { define: { __SENTRY_DEBUG__: "false" } },
  cacheComponents: true,
  // Public pages: served from memory, refreshed in the background after `revalidate`, dropped after `expire`. Target
  // lifetimes per page type (a page lives as long as its shortest read). Admin/photographer writes invalidate the
  // narrow tags they touch immediately (lib/invalidate.ts), so a long lifetime never shows stale approved data.
  cacheLife: CACHE_LIFE,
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

export default withSentryConfig(nextConfig, {
  org: "phone-photography",
  project: "pp-in",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,
  telemetry: false,
  // Source maps are still uploaded; this only stops Sentry from rewriting server dependencies at build time, which put a
  // full SDK copy into every route group and added to cold-start time (controlled local A/B, first request about 16-20% faster).
  buildTimeInstrumentation: false,
});
