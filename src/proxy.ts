import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { withAnon } from "@/db/with-anon";
import { sameOrigin } from "@/lib/csrf";
import { authFetch } from "@/lib/deadline";
import { encodeVariant, variantOf } from "@/lib/query-variant";
import { routeMemo } from "@/lib/route-memo";
import { RESERVED_SLUGS, blogRouteExists, findListing, findService, landingRouteExists, profileServices, renamedCitySlug, renamedProfileSlug } from "@/lib/resolve";

/** Auth routes and the admin / photographer / reviewer areas depend on the session: no shared cache may keep them. */
const noStore = (res: NextResponse) => {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
};

type Role = "customer" | "photographer" | "admin";
const HOME: Record<Role, string> = { admin: "/admin/dashboard", photographer: "/photographer/dashboard", customer: "/" };

// Protected prefix -> required role + where to send anonymous visitors.
const AREAS: { prefix: string; role: Role; login: string }[] = [
  { prefix: "/admin", role: "admin", login: "/login" },
  { prefix: "/photographer", role: "photographer", login: "/photographer/login" },
  { prefix: "/reviewer", role: "customer", login: "/reviewer/login" },
];
// Public auth pages that live under a protected prefix.
const PUBLIC = /^\/(photographer|reviewer)\/(login|register|verify|forgot-password|reset-password)$/;

/**
 * Short per-instance memo for the lookups below (lib/route-memo.ts). They run in front of every public page, cached or
 * not, so without it each visit waits for a database round trip before the page (a CDN hit) can even start. The page
 * itself always renders current data; this only decides 404 vs 200 and the service rewrite.
 */
const memoised = routeMemo(process.env.NODE_ENV === "production");

/**
 * Public dynamic routes whose slugs must exist. Pages stream after a static shell, so a notFound() thrown inside
 * them keeps HTTP 200; checking here, before any response starts, gives crawlers a real 404.
 * Returns true when the path is a valid public page (or not one of these routes).
 */
// Profile paths are not memoised a second time here: profileLookup already is, and stacking both would double the delay.
const publicRouteExists = (pathname: string) =>
  pathname.startsWith("/phone-photographers/p/") ? lookupRoute(pathname) : memoised(`route:${pathname}`, () => lookupRoute(pathname), Boolean);
/** Services of a profile, null when it does not exist. One memoised query serves both the 404 check and the ?service= rewrite. */
const profileLookup = (slug: string, service?: string) =>
  memoised(`profile:${slug}`, () => withAnon((tx) => profileServices(tx, slug)), (s) => s !== null && (!service || s.includes(service)));
async function lookupRoute(pathname: string) {
  try {
    const seg = pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const [root, a, b, c, d] = seg;
    // Root files (robots.txt, favicon.ico, og-default.png…) are app routes named in RESERVED_SLUGS. Any other dotted path
    // (bots probing /PIE.htc, /wp-login.php…) is not a page: a real 404 instead of a "Page not found" page sent with 200.
    if (seg.length === 1 && root.includes(".")) return RESERVED_SLUGS.has(root.split(".")[0]);
    // CMS: /<landing-page-slug> and /blog/<post-slug>. App routes are not slugs.
    if (seg.length === 1 && !RESERVED_SLUGS.has(root)) return await withAnon((tx) => landingRouteExists(tx, root));
    if (root === "blog" && a) return !b && (await withAnon((tx) => blogRouteExists(tx, a)));
    if (root === "services" && a && !b) return !!(await withAnon((tx) => findService(tx, a)));
    if (root !== "phone-photographers" || !a) return true;
    if (a === "p") return !b || !!c ? false : (await profileLookup(b)) !== null;
    if (d) return false;
    return !!(await withAnon((tx) => findListing(tx, a, b, c)));
  } catch {
    return true; // a database hiccup must not turn valid pages into 404s: let the page decide
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Auth route handlers: refuse cross-site writes (login CSRF, forced logout, mail triggering). The upload routes run the
  // same check themselves and stay outside the matcher so their bodies are not buffered here.
  if (pathname.startsWith("/api/")) {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method) || sameOrigin(request.headers)) return noStore(NextResponse.next());
    return noStore(NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 }));
  }
  // /q-variant/<page>.<mask>/<path> is internal (see below): a direct hit goes to the public URL.
  const direct = pathname.match(/^\/q-variant\/[^/]+(\/.*)?$/);
  if (direct) return NextResponse.redirect(new URL(direct[1] ?? "/", request.url), 308);
  // A photographer has a single page. Old per-service URLs (/phone-photographers/p/<slug>/<service>) redirect to it.
  const old = pathname.match(/^\/phone-photographers\/p\/([^/]+)\/([^/]+)\/?$/);
  if (old) return NextResponse.redirect(new URL(`/phone-photographers/p/${old[1]}?service=${old[2]}`, request.url), 308);
  // A renamed profile (migration 0070): the old slug redirects permanently to the current one, query string kept. Done here,
  // before any response starts, so crawlers get a real 308 (a redirect thrown inside the streamed page would not be one).
  const renamed = pathname.match(/^\/phone-photographers\/p\/([^/]+)\/?$/);
  if (renamed && (await profileLookup(decodeURIComponent(renamed[1])).catch(() => undefined)) === null) {
    const to = await withAnon((tx) => renamedProfileSlug(tx, decodeURIComponent(renamed[1]))).catch(() => null);
    if (to) return NextResponse.redirect(new URL(`/phone-photographers/p/${encodeURIComponent(to)}${request.nextUrl.search}`, request.url), 308);
  }
  if (!(await publicRouteExists(pathname))) {
    // A renamed city (migration 0072): /phone-photographers/<state>/<old-city>[/<service>] redirects to the new slug.
    const cityPath = pathname.match(/^\/phone-photographers\/([^/]+)\/([^/]+)(\/[^/]+)?\/?$/);
    if (cityPath && cityPath[1] !== "p") {
      const to = await withAnon((tx) => renamedCitySlug(tx, decodeURIComponent(cityPath[1]), decodeURIComponent(cityPath[2]))).catch(() => null);
      if (to) return NextResponse.redirect(new URL(`/phone-photographers/${cityPath[1]}/${encodeURIComponent(to)}${cityPath[3] ?? ""}${request.nextUrl.search}`, request.url), 308);
    }
    // A 404 must never be kept by a CDN (the page may exist a minute later): override any edge TTL a header rule matched.
    const notFound = NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    notFound.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    return notFound;
  }
  // /phone-photographers/p/<slug>?service=<service> is the public URL. Serve it from the prerendered per-service route
  // instead of rendering the page on every request (reading ?service= in the page makes it dynamic). An unknown
  // service keeps the plain page, which shows the first service.
  const profile = pathname.match(/^\/phone-photographers\/p\/([^/]+)\/?$/);
  const service = request.nextUrl.searchParams.get("service");
  if (profile && service) {
    const slug = decodeURIComponent(profile[1]);
    const services = await profileLookup(slug, service).catch(() => null);
    if (services?.includes(service)) return NextResponse.rewrite(new URL(`/phone-photographers/p/${profile[1]}/${encodeURIComponent(service)}`, request.url));
  }
  // ?page=N and filter keys change the metadata (canonical, robots, title). Metadata that reads searchParams streams into
  // <body>, where Google ignores a canonical, so such a URL is served by /q-variant/<page>.<mask>/<path>, whose metadata comes
  // from that segment and is prerendered into <head>. The query string is kept for the page body. Clean URLs, and query
  // keys that change nothing (utm_*, fbclid), are not rewritten. (lib/query-variant.ts holds the rules.)
  if (request.method === "GET" || request.method === "HEAD") {
    const variant = variantOf(pathname, request.nextUrl.searchParams, RESERVED_SLUGS);
    if (variant) return NextResponse.rewrite(new URL(`/q-variant/${encodeVariant(variant)}${pathname === "/" ? "" : pathname}${request.nextUrl.search}`, request.url));
  }
  const area = AREAS.find((a) => pathname === a.prefix || pathname.startsWith(a.prefix + "/"));
  if (!area) {
    const response = NextResponse.next();
    // The header rules in next.config.ts match by URL only: a write to a public URL must never carry an edge TTL.
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  }
  if (PUBLIC.test(pathname)) return noStore(NextResponse.next()); // login / register pages: never shared-cached

  let response = noStore(NextResponse.next({ request }));
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: authFetch },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list) {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = noStore(NextResponse.next({ request }));
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims() refreshes an expired session and verifies the access token's signature and expiry locally against the
  // project's published signing keys (asymmetric keys; with legacy shared-secret keys it falls back to an Auth server
  // round trip). Unlike getSession() it never trusts an unverified cookie. The page then calls getUser() once more
  // (lib/auth.ts, memoised per render), which also catches sessions revoked server-side, so the proxy no longer needs
  // its own Auth round trip on every navigation.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const role = claims?.app_metadata?.role as Role | undefined;
  // A server action must not get an HTTP redirect: fetch follows it and the form fails with "An unexpected response was
  // received from the server". Let it through: every action checks the role itself and redirect()s the browser properly.
  if (request.method === "POST" && request.headers.has("next-action")) return response;
  if (!claims?.sub) return noStore(NextResponse.redirect(new URL(area.login, request.url)));
  if (role !== area.role) return noStore(NextResponse.redirect(new URL(role ? HOME[role] : area.login, request.url)));
  return response;
}

export const config = {
  matcher: ["/", "/api/auth/:path*", "/admin/:path*", "/photographer/:path*", "/reviewer/:path*", "/services/:path*", "/phone-photographers/:path*", "/blog/:path*", "/q-variant/:path*", "/:slug"],
};
