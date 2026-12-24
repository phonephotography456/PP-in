/**
 * Which public responses Cloudflare may keep, and for how long. Pure and import-free: next.config.ts turns it into
 * response-header rules, scripts/test-cache.mjs tests it.
 *
 * The header is `Cloudflare-CDN-Cache-Control`: only Cloudflare reads it (not browsers, not Vercel), it sets Cloudflare's
 * edge TTL, and the browser keeps Next's own Cache-Control. Nothing is cached until the Cloudflare cache rule exists
 * (docs: PP_IN_CLOUDFLARE_CACHE_CONFIGURATION.md): this only says how long.
 *
 * Why next.config headers and not proxy.ts: Next hides the RSC request headers and the ?_rsc= parameter from the proxy,
 * so the proxy cannot tell an RSC request (same URL as the HTML, different body) from a page request. Header rules are
 * matched against the real request, so the `missing` list below can exclude them.
 *
 * Rules (an allow-list: anything not listed is never marked cacheable):
 *  - the page categories below only;
 *  - never a Next.js RSC / prefetch / router request, a Server Action, or a request with an Authorization header;
 *  - never a search / filter / pagination URL (its query keys are listed in BYPASS_QUERY).
 * The public pages hold no per-visitor data (the signed-in state is read client-side from /api/auth/me), so cookies
 * do not change the page and a cached copy is safe for everyone.
 */

export type EdgeCategory = "home" | "state" | "city" | "profile" | "service" | "blog" | "index";

/** Edge TTL in seconds. Targets agreed for launch; targeted invalidation (lib/invalidate.ts) refreshes sooner. */
export const EDGE_TTL: Record<EdgeCategory, number> = {
  home: 30 * 60,
  state: 60 * 60,
  city: 25 * 60,
  profile: 20 * 60,
  service: 30 * 60,
  blog: 24 * 60 * 60,
  index: 15 * 60,
};

/**
 * After the TTL the edge serves the old copy once and refreshes it in the background (a cold serverless instance needs
 * 5-8 s for its first render, so no visitor or crawler should wait for it), and keeps serving it for up to a day while
 * the origin is failing (stale-if-error) instead of passing a 5xx / timeout on. Purge (lib/invalidate.ts) still removes a copy at once.
 */
export const EDGE_STALE = "stale-while-revalidate=3600, stale-if-error=86400";

/** Request headers that mark a Next.js router / RSC / prefetch / action request, or an authenticated one. */
export const NON_HTML_REQUEST_HEADERS = ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-action", "authorization"] as const;

/** Query keys of Next's RSC fetches and of every search / filter / pagination control (see readFilters in components/Listing.tsx). */
export const BYPASS_QUERY = ["_rsc", "q", "page", "state", "city", "service", "phone", "price", "level", "sort"] as const;

/** `:state` must not match the literal "p" (profile pages live at /phone-photographers/p/<slug>). */
const STATE = ":state((?!p(?:/|$))[^/]+)";

/** Next.js `source` patterns per category. Dynamic segments only match existing pages through the proxy's 404 check (see proxy.ts). */
export const EDGE_SOURCES: Record<EdgeCategory, string[]> = {
  home: ["/"],
  state: [`/phone-photographers/${STATE}`],
  city: [`/phone-photographers/${STATE}/:city`, `/phone-photographers/${STATE}/:city/:service`],
  profile: ["/phone-photographers/p/:slug", "/phone-photographers/p/:slug/:service"],
  service: ["/services", "/services/:service"],
  blog: ["/blog/:slug"],
  // Top-level listing / info pages. Short TTL: no targeted purge covers them, so they refresh when it ends.
  index: ["/locations", "/blog", "/contact-us", "/about-us"],
};

/** next.config.ts `headers()` entries. */
export function edgeHeaderRules() {
  const missing = [
    ...NON_HTML_REQUEST_HEADERS.map((key) => ({ type: "header" as const, key })),
    ...BYPASS_QUERY.map((key) => ({ type: "query" as const, key })),
  ];
  return (Object.keys(EDGE_SOURCES) as EdgeCategory[]).flatMap((category) =>
    EDGE_SOURCES[category].map((source) => ({
      source,
      missing,
      headers: [{ key: "Cloudflare-CDN-Cache-Control", value: `public, max-age=${EDGE_TTL[category]}, ${EDGE_STALE}` }],
    })));
}

/** Paths that are never shared-cached: session-dependent areas and auth routes. Sent as `Cache-Control: private, no-store`. */
export const PRIVATE_SOURCES = ["/admin/:path*", "/photographer/:path*", "/reviewer/:path*", "/login", "/api/auth/:path*", "/auth/:path*"] as const;
