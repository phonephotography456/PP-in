# PP.In — Public caching implementation report

Date: 2026-12-09. Branch `main`, nothing committed, nothing deployed, no Cloudflare / production / R2 / production-database change.

**Summary.** The origin now tells Cloudflare how long each public page type may be kept, never marks private, search, RSC or write requests cacheable, and invalidates only the pages a change touches (Next.js cache tags plus an optional Cloudflare URL purge). Everything was verified against a local production build. **Nothing about the Cloudflare edge, Vercel, or real traffic has been measured**: those need your Cloudflare rules (see `PP_IN_CLOUDFLARE_CACHE_CONFIGURATION.md`) and a deployed environment.

## 0. Pre-existing working-tree changes (before this task)

`git status` was clean at the start of the *session*, but the previous task in this session (admin "Add photographer") left these **uncommitted** changes, which are not part of caching and are still uncommitted: `src/app/admin/actions.ts` (createPhotographer, exitAddPhotographer, approvePhotographer use), `src/app/admin/photographers/page.tsx`, `src/app/admin/photographers/add/`, `src/app/photographer/(panel)/actions.ts`, `src/app/photographer/setup/page.tsx`, `src/app/api/photographer/uploads/route.ts`, `src/lib/admin.ts`, `src/lib/photographer.ts`, `supabase/migrations/0048_admin_create_photographer.sql` (applied to the **local** database only). The caching work edits some of the same files; both sets of changes are in the working tree together.

## 1. Existing caching architecture discovered

- Next.js 16.4.6, React 19.3, App Router, `cacheComponents: true` (partial prerendering), `output: "standalone"`. Hosting is documented as undecided (`docs/OPERATIONS.md`); the task text assumes Vercel. I could not verify Vercel behaviour.
- Data cache: every public read in `src/lib/public.ts` is a `"use cache"` function with one lifetime profile (`public`: stale 300 s, revalidate 3600 s, expire 86400 s) and **one global tag** `public`. Every admin / photographer write called `updateTag("public")`, which dropped **all** public cache entries, for any change (even a contact-message "mark read").
- Pages: public pages are prerendered (static shell, `x-nextjs-postponed`) and stream the parts that read `searchParams` (filters, `?page=`). The streamed parts are anonymous data; the signed-in state is read client-side from `/api/auth/me`. Measured: the HTML of a public page is identical for anonymous and cookie-carrying visitors (visible text compared).
- Response headers before this work (measured on a production build): every public page was `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`; static prerendered auth pages (`/login`, `/photographer/login`, `/photographer/register`, `/reviewer/login`) were `s-maxage=3600, stale-while-revalidate=82800` (shared-cacheable). No CDN-specific header existed anywhere.
- Client: `staleTimes` 600 s / 1800 s; image optimizer `minimumCacheTTL` 1 year; R2 uploads written with `Cache-Control: public, max-age=31536000, immutable` under a **new random key per upload** (never overwritten).
- `src/proxy.ts` (Next 16 proxy): role gates for `/admin`, `/photographer`, `/reviewer`; 404 pre-check for public dynamic routes; CSRF check on `/api/auth/*` writes.
- RSC: Next serves HTML and RSC payload from the **same URL**, separated only by request headers (`RSC`, `Next-Router-*`) and `?_rsc=`. A CDN cache key ignores those. **Important finding:** Next hides these headers and `?_rsc=` from `proxy.ts` (verified by logging in dev), so the proxy cannot tell the two apart. This decided the design (section 3).
- Existing tests: `npm test` = `test-rls`, `test-pricing`, `test-database`; plus `scripts/test-*.mjs` for other areas. None covered cache headers or invalidation.
- An unused `src/lib/cache-tags.ts` (committed, no importers) defined tags that no code used; it was replaced.

## 2. Files changed

| File | Change |
|---|---|
| `src/lib/edge-cache.ts` (new) | Pure policy: edge TTL per page category, URL patterns, request headers and query keys that exclude a request, private paths. |
| `next.config.ts` | `headers()` now emits the `Cloudflare-CDN-Cache-Control` rules and `Cache-Control: private, no-store` for private paths; `cacheLife` profiles per page type. |
| `src/lib/cache-life.ts` (new) | Lifetimes per page type (shared by `next.config.ts` and `public.ts`). |
| `src/lib/cache-tags.ts` (rewritten) | Tag names, `photographerPlan` / `blogPlan` / `landingPlan` / `homePlan` (tags + URL paths), and the `Invalidation` collector. Pure, import-free. |
| `src/lib/invalidate.ts` (new) | `footprintOf` (slugs that decide where a photographer appears), `flush` (expire tags, then purge Cloudflare). |
| `src/lib/public.ts` | Each cached read now has its page-type lifetime and narrow tags (plus the global `public` tag). |
| `src/proxy.ts` | `private, no-store` on auth routes, area pages, redirects; `no-store` edge header on 404 rewrites and on non-GET/HEAD requests to public URLs; matcher now includes `/`. |
| `src/app/admin/actions.ts` | `run()` collects an `Invalidation` and flushes after commit; photographer, package, image, review, homepage, blog, landing and contact actions record exactly what they touched. |
| `src/app/photographer/(panel)/actions.ts` | Same for the photographer panel (footprint before and after the change); `deactivateAccount` too. |
| `src/app/api/photographer/uploads/route.ts` | Targeted flush instead of the global tag. |
| `src/lib/admin.ts` | `approvePhotographer` extracted (used by the add-photographer work, unchanged behaviour of the Approve button). |
| `scripts/test-cache.mjs`, `scripts/test-cache-browser.mjs` (new), `package.json` (`test:cache`), `.env.example` (two optional variable names, no values) | Tests and config. |
| `PP_IN_CLOUDFLARE_CACHE_CONFIGURATION.md` (new) | Dashboard guide. |

## 3. Cache policy per route category

How the edge header is delivered: `Cloudflare-CDN-Cache-Control: public, max-age=N`. Only Cloudflare reads it (not browsers, not Vercel's CDN), so it cannot change browser or Vercel behaviour. It is sent from `next.config.ts` header rules, **not** from the proxy, because only header rules are matched against the real request (so they can exclude RSC requests); the proxy cannot see RSC requests.

| Category | URL | Edge TTL sent | Next data cache `revalidate` |
|---|---|---|---|
| Homepage | `/` | 30 min | 30 min (home reads) |
| State | `/phone-photographers/<state>` | 60 min | 60 min |
| City listing | `/phone-photographers/<state>/<city>[/<service>]` | 25 min | 25 min |
| Profile | `/phone-photographers/p/<slug>[/<service>]` | 20 min | 20 min |
| Service | `/services`, `/services/<service>` | 30 min | 30 min |
| Blog article | `/blog/<slug>` | 24 h | 24 h for the article read; **the page itself still revalidates after 60 min** because the shared header/footer reads (`public`, 60 min) are on every page |
| Search / filter / pagination (any query string), `/phone-photographers` list, `/blog` index, `/locations`, CMS pages, about/contact/terms | | none (bypass) | unchanged |
| Admin, photographer, reviewer, `/login`, `/auth/*`, `/api/auth/*` | | none; `Cache-Control: private, no-store` | |
| Non-GET/HEAD to any public URL, 404 pages | | `Cloudflare-CDN-Cache-Control: no-store` | |
| R2 images | | unchanged: already `immutable`, 1 year, unique key per upload | |

Excluded from the edge header (all rules): requests with `RSC`, `Next-Router-State-Tree`, `Next-Router-Prefetch`, `Next-Router-Segment-Prefetch`, `Next-Action`, `Authorization` headers, and any of the query keys `_rsc q page state city service phone price level`.

Browser `Cache-Control` of public pages is left as Next sends it (`private, no-cache, no-store`), so browsers always revalidate with the edge; client navigation still uses `staleTimes`. The edge header is the only thing that enables CDN storage. I did not set a browser TTL: it would add staleness with no safe way to purge it.

## 4. Invalidation

Every cached public read carries the global tag `public` and narrow tags: `photographer:<slug>`, `state:<slug>`, `city:<slug>`, `index` (anything spanning all locations), `home`, `blog`, `blog:<slug>`, `landing:<slug>`.

| Change | Tags expired | Cloudflare URLs purged (when configured) |
|---|---|---|
| Photographer create / approve / edit / suspend, package edit or status, portfolio image or videos, review approve/reject, own-profile edits, uploads, deactivation | that photographer, its state, its city, `index`, `home` (before **and** after the change, so a slug / city move refreshes both places) | `/`, `/phone-photographers`, profile + each service page, state page, city page + city/service pages, `/services/<svc>` |
| Blog create / edit / publish / unpublish / delete | `blog`, `blog:<slug>` (old and new slug) | `/blog/<slug>` |
| Landing page change | `landing:<slug>` | `/<slug>` |
| Homepage banner / sections / featured items | `home` | `/` |
| Contact messages | nothing | nothing |
| Branding, footer, master data (services, brands, models), states / cities, team, anything not listed | `public` (everything) | purge everything |

Guarantees:
- The flush runs **after** the transaction committed. A thrown error rolls the write back and nothing is flushed (verified, below).
- A write that records nothing flushes everything (safe default). A write that says it touches nothing public (`none()`) flushes nothing.
- Order: expire Next tags first, then purge Cloudflare, so the request after the purge renders fresh data.
- Cloudflare purge is **off** until `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` are set (server only). It never throws; failures are logged as `cloudflare purge failed`.
- Photographer-panel saves that return a field error after a **partial save** (existing behaviour: valid fields are kept) still flush, because those fields were committed.

## 5. Security and privacy safeguards

- Allow-list design: a page gets an edge TTL only if it matches one of the listed patterns and carries none of the excluded headers / query keys.
- Private areas and auth routes get `Cache-Control: private, no-store` from both `next.config.ts` and the proxy (including the redirects). This also fixes the pre-existing `s-maxage=3600` on the static login/register pages.
- Public pages never set a cookie and show the same content to anonymous and cookie-carrying visitors (tested).
- RSC and HTML never share an entry: the RSC request gets no edge header (not even on Next's `?_rsc` redirect step), plus the Cloudflare rule excludes the headers and any query string.
- Writes to public URLs are marked `no-store`; 404s are marked `no-store`.
- No secrets printed or logged. New variables are server-only and absent from `NEXT_PUBLIC_*`.
- No authentication or authorization code changed. RLS untouched.

## 6. Tests executed (exact results, local production build on port 3100)

`node scripts/test-cache.mjs` (no server): policy + invalidation plans. With `APP_URL=http://localhost:3100`: adds live header checks.

```
APP_URL=http://localhost:3100 node scripts/test-cache.mjs
94 PASS, 0 FAIL, 1 SKIP ("blog article": no published post in the local database) -> "all passed"
```

Covers: TTL for every page type and sample URL; bypass for `/phone-photographers`, `/blog`, `/search`, `/locations`, admin / photographer / reviewer / login / api paths, landing pages, deeper paths; every excluded header and query key present in every rule; only `Cloudflare-CDN-Cache-Control` is emitted; live headers on home, state, city, profile and service pages (value, no Set-Cookie, HTML); live bypass for search, `?page=`, `?price=`, `?service=`, `/search`, `/phone-photographers`, `/blog?page=2`; RSC / prefetch / state-tree requests (redirect step and payload carry no edge header, payload is not HTML and differs from the HTML); Authorization request; anonymous vs cookie-carrying page content; private pages are `private`/`no-store` with no edge header; `/api/auth/me`; cross-site POST to `/api/auth/login` (403, `no-store`); POST/PUT/PATCH/DELETE on a public URL carry no cacheable edge header; invalidation plans (profile change hits its own profile, state, city, homepage, service pages and **not** another photographer, another city or the whole site; blog / landing / homepage plans; unknown write flushes everything; `none()` flushes nothing; missing photographer flushes nothing).

```
APP_URL=http://localhost:3100 PW_DIR=... CHROME_PATH=... node scripts/test-cache-browser.mjs
9 PASS, 0 FAIL -> "all passed"
```
Real browser, real admin session: profile, other profile and city listing warm (cached); a **database-only** change is **not** visible (proves the page is served from cache); a **failed** admin save (invalid email) shows the error and the cache is **not** invalidated; a successful save shows the new name on the profile **and** the city listing immediately; an unrelated profile is untouched; restore through the app works.

`npm test` (existing suite): `test-rls` and `test-pricing` pass; `test-database` has **2 FAIL**, both about `contact_messages` (`anon` INSERT privilege / `anon` reading `email`). They are **pre-existing and unrelated**: migration `0045_contact_messages.sql` deliberately grants `anon` INSERT and the test predates it; I did not touch that table.

Not covered by an automated test: the Cloudflare purge call itself (needs a real zone and token), and a real **flush after a failed transaction for every action** (verified for the admin photographer save; the others share the same `run()` code path).

## 7. Build, lint, type-check

- `npm run build`: succeeds (final run: "Compiled successfully", 213/213 static pages generated).
- `npx tsc --noEmit`: clean.
- `npx eslint src scripts/test-cache*.mjs`: **2 errors, 16 warnings, all pre-existing**: the 2 errors are in `src/components/NavigationProgress.tsx` (React-compiler ref rules; file untouched), the warnings are existing unused imports plus none introduced by this change.

## 8. Remaining limitations and risks

1. **Nothing measured at the edge.** No Cloudflare rule exists yet, so no `CF-Cache-Status`, hit ratio, Vercel invocation or Supabase query reduction was measured. `Cloudflare-CDN-Cache-Control` taking precedence over Next's `private, no-store` is documented Cloudflare behaviour but **unverified on your zone**: check it first (guide, section 6).
2. **Hosting unverified.** The repo documents hosting as undecided. I did not test on Vercel; Vercel may add its own cache headers. The edge header is Cloudflare-only on purpose, so Vercel's own caching is not changed by this work.
3. **Without the purge token, an edit can sit at the edge up to the TTL** (profile 20 min, state 60 min, blog 24 h). With the token, the edited photographer's own pages refresh at once; pages elsewhere that merely mention them (for example another city's "N photographers" count) refresh when their TTL ends. **Do not enable the blog rule at 24 h before the purge works.**
4. **Blog:** the Next-side page revalidates hourly even though the edge TTL is 24 h, because the layout's shared reads live 60 min. This is safe (edge copies refresh on purge or after 24 h) but means the origin is hit once an hour per blog article that someone requests after a purge.
5. **Rare site-wide changes** (branding, footer, master data, team) purge everything, as before. They were not narrowed: the header/footer and filter lists are on every page.
6. **Search / filters / pagination / `?service=`** are not edge-cached (as requested); `/phone-photographers` list, `/blog` index, `/locations`, CMS landing pages and static info pages are not in your target table and are not edge-cached either.
7. `CDN` hit counts for pages that Cloudflare only caches per exact URL: `www` vs apex, trailing slash and `?utm_...` variants are separate (or uncached) entries. Redirect `www` to the apex and keep marketing parameters out of internal links.
8. The proxy's 60 s in-memory route check (existing) can still serve a 404/200 decision for up to 60 s per instance after a page appears or disappears; the purge covers the CDN side.
9. Admin purges rely on the exact URL `NEXT_PUBLIC_SITE_URL` + path; set that variable correctly in production.
10. Dev-only observation: the local rate limiter (`app_private.rate_limits`) blocked repeated browser-test logins (HTTP 429) until its two rows were deleted from the **local** database.

## 9. Actual performance measurements

Only local, indicative, **not** CDN results:
- Warm (cached) response from the local production server: profile page time-to-first-byte ≈ 27 ms, total ≈ 122 ms (one sample).
- PostgreSQL transaction counter (`pg_stat_database`) across 30 warm requests per page: profile 15, state 9, home 18. This counter also includes the local Supabase background services and the measurement queries themselves, so it is an upper bound (at most about 0.5 transactions per request, versus several queries per uncached render); it is **not** a clean per-request query count.

To measure the real effect, follow section 6 of the Cloudflare guide plus: Cloudflare Analytics → Caching (cache ratio), Vercel → Usage → Function invocations, Supabase → Reports → API/Database requests, compared for the same weekday before and after the rules go live.

## 10. Exact manual Cloudflare steps still required

All in `PP_IN_CLOUDFLARE_CACHE_CONFIGURATION.md`. In short, in this order:
1. Deploy this build (header rules only; nothing caches yet).
2. Create Cache Rule 4 (bypass private/dynamic) first, then Rules 2 and 3 (assets / images, optional).
3. Create an API token with only **Zone → Cache Purge → Purge**, set `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` as server secrets, redeploy, and confirm a manual save purges (guide section 6, test 5).
4. Create Cache Rule 1 (public pages) **without** the `/blog/` line; verify headers; add the blog line after the purge test passes.
5. Verify `CF-Cache-Status` MISS then HIT on public pages, and DYNAMIC / BYPASS on `?page=2`, `/search?q=`, an `RSC: 1` request, admin, and POST.
6. Do not create any "Cache Everything" rule.

Rollback: disable Cache Rule 1.

## Reproduce

```bash
npm run build && npx next start -p 3100
APP_URL=http://localhost:3100 node scripts/test-cache.mjs
APP_URL=http://localhost:3100 PW_DIR=<playwright-core dir> CHROME_PATH=<chrome> node scripts/test-cache-browser.mjs   # needs seeded local data + admin in seed-credentials.local.json
curl -sI http://localhost:3100/phone-photographers/<state> | grep -iE "cloudflare|cache-control"
```
