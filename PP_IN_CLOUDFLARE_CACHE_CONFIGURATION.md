# PP.In — Cloudflare cache configuration

Status: **prepared, not applied.** Nothing here has been changed in Cloudflare. Apply and verify it yourself, on staging first if you have one.

## 0. How the pieces fit

- The origin (the Next.js app) decides **how long** a public page may be kept. It sends the response header `Cloudflare-CDN-Cache-Control: public, max-age=<seconds>` on the allow-listed public pages only (see `src/lib/edge-cache.ts`). Only Cloudflare reads this header. Browsers and Vercel ignore it, and the browser keeps Next's own `Cache-Control`.
- Cloudflare does **not** cache HTML unless a Cache Rule makes the request eligible. Until you create the rules below, nothing is cached at the edge and the site behaves as before.
- The rules below say **which requests are eligible**. The origin header then sets the TTL. If the header is missing, the rule does not cache the response.
- Search, filters, pagination, RSC / prefetch requests, API routes, auth, admin, photographer and reviewer areas are never eligible.

Header sent per page type (set by the app, shown here for reference):

| Page | URL pattern | `Cloudflare-CDN-Cache-Control` |
|---|---|---|
| Homepage | `/` | `public, max-age=1800` (30 min) |
| State page | `/phone-photographers/<state>` | `public, max-age=3600` (60 min) |
| City listing | `/phone-photographers/<state>/<city>` and `/<service>` | `public, max-age=1500` (25 min) |
| Photographer profile | `/phone-photographers/p/<slug>` and `/<service>` | `public, max-age=1200` (20 min) |
| Service page | `/services`, `/services/<service>` | `public, max-age=1800` (30 min) |
| Blog article | `/blog/<slug>` | `public, max-age=86400` (24 h) |

## 1. Rules, in this order

Cloudflare evaluates Cache Rules top to bottom and **all matching rules apply; a later rule overrides an earlier one for the same setting.** Create them in this order, so the bypass rules come last and win.

Dashboard: **Caching → Cache Rules → Create rule** (use "Edit expression" to paste the expressions).

### Rule 1 — Public HTML pages: eligible, origin sets the TTL

- Name: `PP.In public pages - eligible`
- Expression:

```
(http.host eq "phonephotography.in"
 and http.request.method in {"GET" "HEAD"}
 and http.request.uri.query eq ""
 and not any(http.request.headers.names[*] in {"rsc" "next-router-state-tree" "next-router-prefetch" "next-router-segment-prefetch" "next-action" "authorization"})
 and (http.request.uri.path eq "/"
   or starts_with(http.request.uri.path, "/phone-photographers/")
   or starts_with(http.request.uri.path, "/services")
   or starts_with(http.request.uri.path, "/blog/")))
```

- Cache eligibility: **Eligible for cache**
- Edge TTL: **Use cache-control header if present, bypass cache if not**
  (this is what makes the origin's `Cloudflare-CDN-Cache-Control` the single source of the TTL, and it means any page the app did not mark, such as a 404, is not cached)
- Browser TTL: **Respect origin TTL** (the origin's `Cache-Control` is `private, no-cache`, so browsers always revalidate against the edge; this is intended: edge hits are cheap and an edit never hides behind a browser copy)
- Cache key: leave the default (full URL, host, scheme). Do **not** ignore the query string and do **not** add cookies or headers to the key.
- Serve stale content while revalidating: off. Respect strong ETags: on (default).

Notes:
- `http.request.uri.query eq ""` is the main protection: every search, filter, `?page=`, `?service=` and Next `?_rsc=` request has a query string and is therefore not eligible.
- The header exclusions are a second layer. Next.js sends `RSC: 1` (and `Next-Router-*`) on its client navigations and prefetches **to the same URL as the HTML**. Cloudflare's cache key does not include request headers and ignores `Vary` (except `Accept-Encoding`), so without this exclusion an RSC payload could be stored under the HTML URL. The app also refuses to send the edge header for those requests, so both sides have to fail for this to go wrong.
- Pages of the site that are not listed here (`/locations`, `/blog` index, `/phone-photographers` list, `/about-us`, `/contact-us`, CMS landing pages at `/<slug>`, ...) are intentionally not cached at the edge in this first version.

### Rule 2 — Static assets: long cache

- Name: `PP.In static assets`
- Expression:

```
(http.host eq "phonephotography.in" and starts_with(http.request.uri.path, "/_next/static/"))
```

- Eligible for cache; Edge TTL: **Use cache-control header if present** (Next sends `public, max-age=31536000, immutable` for these hashed files); Browser TTL: **Respect origin TTL**.

(`/_next/static` is cached by Cloudflare by default as well; the rule only makes it explicit. Skip it if you prefer.)

### Rule 3 — Images served by R2 (`R2_PUBLIC_URL` host)

The upload code writes every image under a new random key with `Cache-Control: public, max-age=31536000, immutable` and never overwrites a key. A replaced photo gets a new URL, so a one-year immutable cache is correct and no purge is ever needed for images.

If the bucket is served from a custom domain behind Cloudflare, add:

- Name: `PP.In R2 images`
- Expression: `(http.host eq "<your R2 public hostname>")`
- Eligible for cache; Edge TTL: **Use cache-control header if present**; Browser TTL: **Respect origin TTL**.

If it is served from the default `*.r2.dev` host, Cloudflare does not apply your zone rules to it; the origin header already gives browsers the one-year policy. (`r2.dev` is rate limited and not meant for production; a custom domain is the usual choice. This guide does not change the R2 setup.)

Optimized images (`/_next/image?...`) have a query string and are cached by the Next.js image optimizer for a year (`minimumCacheTTL`). To let Cloudflare keep them too, add a rule for `starts_with(http.request.uri.path, "/_next/image")` with Edge TTL "Use cache-control header if present". The query string **must stay in the cache key** for this rule (it carries the source URL and width).

### Rule 4 — Bypass (create last)

- Name: `PP.In never cache - private and dynamic`
- Expression:

```
(http.host eq "phonephotography.in"
 and (starts_with(http.request.uri.path, "/admin")
   or starts_with(http.request.uri.path, "/photographer")
   or starts_with(http.request.uri.path, "/reviewer")
   or starts_with(http.request.uri.path, "/login")
   or starts_with(http.request.uri.path, "/auth")
   or starts_with(http.request.uri.path, "/api/")
   or starts_with(http.request.uri.path, "/search")
   or http.request.method in {"POST" "PUT" "PATCH" "DELETE"}))
```

- Cache eligibility: **Bypass cache**.

Why this rule is last: bypass settings placed after the eligibility rules override them if an expression ever overlaps. It also protects you if someone later broadens Rule 1.

The origin already sends `Cache-Control: private, no-store` for all of these paths, and no `Cloudflare-CDN-Cache-Control`, so they would not be cached anyway; the rule makes that explicit and survives a code regression.

## 2. Things you must NOT do

- Do **not** create a "Cache Everything" rule for the whole zone or for `/*`. It would cache login pages, the API, RSC payloads and error pages.
- Do **not** enable "Ignore query string" or "Sort query string" on any rule that covers the filterable pages: `?q=`, `?page=`, `?service=` would collapse onto one entry.
- Do **not** add cookies to the cache key and do **not** cache responses that set cookies. Public pages never set a cookie (checked by `scripts/test-cache.mjs`).
- Do **not** turn on "Always Online" for the HTML pages: it can serve stale copies after the origin has been updated.
- Do **not** enable Cloudflare "Rocket Loader" or HTML minification features that rewrite the HTML without re-testing hydration.
- Do **not** raise the blog TTL above 24 h or enable the 24 h blog rule before the purge token in section 4 is configured (see "Blog" below).

## 3. Cache key notes

- Default key = scheme + host + path + query string. Keep it.
- The HTML and the RSC payload of one page share a URL. They are kept apart only by never caching the RSC one: the `RSC` / `Next-Router-*` header exclusion in Rule 1 plus the empty-query condition (Next adds `?_rsc=` to its RSC fetches).
- Compression: leave Cloudflare's default (it varies on `Accept-Encoding` itself).
- Tiered Cache (Smart Tiered Cache Topology) can be enabled: it only reduces origin fetches and does not change what is cacheable.

## 4. Purge (invalidation) — required for the long TTLs

The app invalidates its own Next.js cache on every change (targeted tags). For Cloudflare it can purge the affected URLs through the Cloudflare API after a successful save. This is **off until you provide two server-side environment variables**:

| Variable | Value |
|---|---|
| `CLOUDFLARE_ZONE_ID` | Zone ID of `phonephotography.in` (Overview page, right column) |
| `CLOUDFLARE_API_TOKEN` | An API token with the single permission **Zone → Cache Purge → Purge**, restricted to that one zone |

Rules for these two values: server runtime only (never `NEXT_PUBLIC_`), stored in the hosting platform's secret store, never in Git. If either is missing the app skips the purge silently and relies on TTLs only.

What gets purged (exact URLs, `NEXT_PUBLIC_SITE_URL` + path, never the whole zone for a normal edit):

- Photographer change (profile, package, portfolio image, review, approval, suspension): `/`, `/phone-photographers`, the photographer's profile and each service page, their state page, their city page and city+service pages, and `/services/<service>` for each of their services. For an edit that moves the photographer (slug or city change) both the old and the new URLs are purged.
- Blog article create / edit / publish / unpublish / delete: `/blog/<slug>` (old and new slug).
- CMS landing page change: `/<slug>`.
- Homepage content (banner, sections, featured items): `/`.
- Site-wide data (branding, footer, master data such as services, brands, models, states, cities): the app falls back to "purge everything". This is rare and deliberate: the header, footer and filter lists appear on every page.

Behaviour you should know:

- Pages not on that list (for example another city's listing that shows a changed "N photographers" count) refresh when their TTL ends (25-60 min). That is the accepted trade-off of targeted purging.
- The photographer's **own** pages refresh immediately: the app first expires its Next.js cache and only then purges Cloudflare, so the next request after the purge renders fresh data.
- If a purge call fails, the save still succeeds; the failure is logged (`cloudflare purge failed`) and the pages refresh when their TTL ends.
- Cloudflare allows 30 URLs per purge call (the app batches), and rate limits purge calls per plan. Bulk imports of many photographers can hit that limit; they then fall back to TTL.
- Manual purge when needed: Caching → Configuration → Purge Cache → **Custom Purge** → URLs. Use "Purge Everything" only for emergencies.

### Blog

A 24 h edge TTL means a blog edit is invisible for up to 24 h unless the purge works. Do not enable that part of Rule 1 for blog URLs until you have confirmed, with the test in section 6, that purging works. To start safely, narrow the blog line of Rule 1 away (delete the `starts_with(... "/blog/")` line) and add it back after the check.

## 5. Order of operations for rollout

1. Deploy the application version that contains the header rules (no behaviour change yet: nothing is cached at the edge).
2. Create Rule 4 (bypass), then Rule 2 and Rule 3 if wanted.
3. Create `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` and deploy; confirm a purge works (section 6).
4. Create Rule 1 last, first with the blog line removed. Check the headers (section 6). Add the blog line after a successful purge test.
5. Watch the origin request graph and error rate for a day.

Rollback: disable Rule 1 (the pages stop being eligible immediately; already stored copies expire by their TTL, or use Purge Everything).

## 6. How to verify (after you applied it)

```bash
# 1. Origin header is present on a public page, absent on private ones
curl -sI https://phonephotography.in/ | grep -iE "cloudflare-cdn-cache-control|cache-control|cf-cache-status"
curl -sI https://phonephotography.in/photographer/login | grep -iE "cloudflare-cdn-cache-control|cache-control|cf-cache-status"

# 2. MISS then HIT on a cacheable page (run twice; Age grows on a HIT)
curl -sI https://phonephotography.in/phone-photographers/<state> | grep -iE "cf-cache-status|age"

# 3. Bypass: query string, search, RSC must never be HIT
curl -sI "https://phonephotography.in/phone-photographers/<state>?page=2" | grep -i cf-cache-status      # expect DYNAMIC or BYPASS
curl -sI "https://phonephotography.in/search?q=wedding"               | grep -i cf-cache-status      # expect DYNAMIC or BYPASS
curl -sI -H "RSC: 1" "https://phonephotography.in/phone-photographers/<state>" | grep -iE "cf-cache-status|content-type"

# 4. HTML must stay HTML after an RSC request for the same URL
curl -s  https://phonephotography.in/phone-photographers/<state> | head -c 200      # expect <!DOCTYPE html

# 5. Invalidation: edit a photographer's name in the admin, then
curl -s https://phonephotography.in/phone-photographers/p/<slug> | grep -c "<new name>"   # expect > 0 immediately
curl -sI https://phonephotography.in/phone-photographers/p/<slug> | grep -i cf-cache-status  # MISS right after the purge, HIT on the next request
```

`CF-Cache-Status` values: `HIT` served from the edge, `MISS` fetched from the origin and stored, `EXPIRED` stale entry refetched, `DYNAMIC` not eligible (no rule or TTL), `BYPASS` rule says bypass. Anything other than `DYNAMIC` / `BYPASS` on a private path, a query-string URL, an `RSC: 1` request or a POST is a **configuration error: disable Rule 1 and investigate**.

Origin-side checks that need no Cloudflare: `APP_URL=http://localhost:3100 node scripts/test-cache.mjs` (see the report).
