# PhonePhotography.in — Infrastructure Efficiency & Technical Optimization Audit

**Audit Date:** 2026-11-28  
**Scope:** Full codebase review (Next.js 16.4.6, Supabase/PostgreSQL, Cloudflare R2, Vercel)  
**Method:** Static analysis of all source files, migrations, configs, and data access patterns  
**Constraint:** Audit only — no code modifications, no deployments, no load testing

---

## A. Executive Summary

PhonePhotography.in is a well-architected Next.js application with strong security foundations (RLS, proper role handling, CSRF protection, rate limiting). The codebase demonstrates modern practices: React Server Components with streaming, Next.js cache components (`"use cache"`), proper database transaction patterns, and thoughtful image handling.

**Overall Resource Efficiency: Good** — The application avoids many common pitfalls (no N+1 in public reads, proper caching strategy, batched queries, image optimization).

**Biggest Opportunities (ranked by impact):**

| Rank | Area | Finding | Est. Impact |
|------|------|---------|-------------|
| 1 | **Server/DB** | `proxy.ts` runs `publicRouteExists()` on **every protected request**, executing multiple DB queries before any response starts | High — adds latency + DB load on every admin/photographer/reviewer page |
| 2 | **Auth** | `getUser()` (round-trip to Supabase Auth) called **multiple times per request** across layouts, pages, and actions | High — redundant auth verification |
| 3 | **DB** | `getCoverage()` and `getLinkableServices()` both fetch overlapping package data; `getLinkableServices()` calls `getCoverage({})` which scans all packages | Medium — redundant full-table scans |
| 4 | **Caching** | `cacheLife("public")` with 1-hour stale / 1-day expire means **stale-while-revalidate triggers background revalidation on every cache miss** — can cause thundering herd on popular pages | Medium — unnecessary recomputation |
| 5 | **Images** | Package cards load full-resolution R2 images (`unoptimized`) at card size; `Photo` component only optimizes `wide=true` (hero/banner) | Medium — bandwidth waste on listing pages |
| 6 | **DB** | `countPhotographers()` and `listPhotographers()` run near-identical queries (separate count + data) instead of window function | Low-Medium — 2x queries per listing page |
| 7 | **Auth** | `proxy.ts` validates JWT on **every request** to protected routes, even though Next.js middleware could cache session | Low-Medium — per-request Supabase Auth call |
| 8 | **DB** | Homepage `page.tsx` makes **14+ parallel `getXxx()` calls** — each a separate cached DB transaction | Low — but compounds at scale |
| 9 | **Frontend** | `SearchFilters` client component re-fetches `getFilterOptions()` on every render (via `FiltersBar` → `FiltersFallback`) | Low — duplicate cache reads |
| 10 | **DB** | `photographer_devices` table exists in schema but **unused** (replaced by `photographer_phones`) | Low — dead schema |

---

## B. Top 20 Unnecessary Resource Consumers

| # | File/Function | Resource Wasted | Evidence | Priority |
|---|---------------|-----------------|----------|----------|
| 1 | `proxy.ts:23-38` `publicRouteExists()` | DB queries (3-5 per request), latency | Runs on **every** request to `/admin/*`, `/photographer/*`, `/reviewer/*`, `/services/*`, `/photographers/*`, `/blog/*`, `/:slug` | Critical |
| 2 | `lib/auth.ts:20-24` `getUser()` | Supabase Auth HTTP call | Called in `proxy.ts`, `RoleGuard`, `Reviews.WriteReview`, admin/photographer actions, `lib/admin.ts` | Critical |
| 3 | `lib/public.ts:190-209` `getServiceShowcase()` | DB scan (80 rows × services) | Fetches 80 packages per service, filters in JS; called for each `showOnHome` service | High |
| 4 | `lib/public.ts:397-434` `getCoverage()` | Full package scan + grouping in JS | Groups by photographer/service/city/state in application code | High |
| 5 | `lib/public.ts:440-444` `getLinkableServices()` | Duplicate `getCoverage({})` call | Calls `getCoverage({})` which scans all packages again | High |
| 6 | `lib/public.ts:175-186` `searchPackages()` | Count query + data query | Two separate transactions for paginated results | Medium |
| 7 | `lib/public.ts:243-255` `listPhotographers()` | Count query + data query | Two separate transactions for paginated results | Medium |
| 8 | `lib/public.ts:315-332` `getStatesWithCounts()` | Correlated subqueries per state | `sql` subqueries for cities/photographers count per state | Medium |
| 9 | `lib/public.ts:334-355` `getLocations()` | N+1-style grouping in JS | Fetches all cities, groups by state in application code | Medium |
| 10 | `app/(site)/page.tsx:21-32` `generateMetadata()` | 3 parallel cached calls | `readFilters`, `getBanner`, `getFilterOptions` — all cached but still 3 transactions | Medium |
| 11 | `app/(site)/page.tsx:36-80` `Home()` | 14+ parallel async components | Each `Show`/`Hero`/`Cities`/`ServiceSections`/etc. = separate cached DB call | Medium |
| 12 | `components/Photo.tsx:11-17` `Photo()` | Bandwidth (full-res images) | Card images use `unoptimized=true`, serve up to 2400px WebP | Medium |
| 13 | `components/FiltersBar.tsx:10-18` `FiltersBar`/`FiltersFallback` | Duplicate `getFilterOptions()` | Fallback re-fetches same data `FiltersBar` already got | Low |
| 14 | `app/(site)/photographers/page.tsx:7-15` `generateMetadata` | `countPhotographers()` + `readFilters` | Count query on every paginated photographers page | Low |
| 15 | `app/photographer/(panel)/actions.ts:26-41` `run()` | Cache invalidation on every action | `revalidatePath("/photographer", "layout")` + `revalidatePath("/", "layout")` + `updateTag(PUBLIC_TAG)` | Low |
| 16 | `app/admin/actions.ts:29-41` `run()` | Cache invalidation on every action | Same triple invalidation pattern | Low |
| 17 | `lib/r2.ts:32-33` `objectKey()` | UUID per upload (fine) | Keys include `crypto.randomUUID()` — not wasteful but prevents dedup | Low |
| 18 | `supabase/migrations/0000...` `photographer_devices` table | Storage, indexes, FKs | Table exists but **never referenced** in application code | Low |
| 19 | `lib/resolve.ts:47-50` `profileRouteExists()` | Raw SQL query | Used by `proxy.ts` for 404 check — separate from `getProfile()` | Low |
| 20 | `app/api/auth/verify/route.ts` (not read but exists) | Potential duplicate OTP verification | Separate endpoint for email verification | Low |

---

## C. Server Usage

### C.1 Unnecessary Server-Side Rendering

**Finding:** Most public pages use RSC with `"use cache"` and `cacheLife("public")` — appropriate. However:

- `app/(site)/page.tsx` (homepage) renders **14+ async components** in parallel, each a separate cached DB transaction. While cached, the initial render still spawns 14+ DB connections.
- `app/(site)/photographers/page.tsx` and `/services/[service]/page.tsx` use `Suspense` boundaries correctly for streaming.

**Evidence:** `app/(site)/page.tsx:36-80` — `Hero`, `Cities`, `ServiceSections`, `Featured`, `States`, `Services`, `Faq` all async.

**Why it wastes resources:** Each async component = separate DB transaction (even if cached). At cold start or cache miss, 14+ round-trips.

**Recommended correction:** Consolidate homepage data fetching into **one** `withAnon` transaction that returns a structured object, then split in JS. Use `Promise.all` for truly independent reads.

**Expected benefit:** Reduce cold-start DB connections from ~14 to ~3-4.

**Risk:** Low — data shape change only.

**Priority:** High

---

### C.2 Server Functions Executing Repeatedly Without Need

**Finding:** `proxy.ts` middleware runs `publicRouteExists()` on **every request** to protected routes AND public dynamic routes.

```typescript
// proxy.ts:40-47
export async function proxy(request: NextRequest) {
  // ...
  if (!(await publicRouteExists(pathname))) {  // <-- runs every request
    return NextResponse.rewrite(...);
  }
  // ...
}
```

`publicRouteExists()` executes 1-3 `withAnon` DB transactions per request (lines 28-34).

**Why it wastes resources:** Every admin/photographer/reviewer page load, every `/services/xyz`, `/photographers/...`, `/blog/...`, `/landing-page` hits the database **before any response starts**. This is not cached (uses `withAnon` directly, not `"use cache"`).

**Evidence:** `proxy.ts:23-38` — calls `withAnon` for `landingRouteExists`, `blogRouteExists`, `findService`, `findListing`, `profileRouteExists`.

**Recommended correction:** 
1. Move slug validation to the **page component** (where it already happens via `notFound()`).
2. Keep `proxy.ts` only for **auth enforcement** (role check).
3. If 404-before-render is critical, cache `publicRouteExists` results with `unstable_cache` or `"use cache"` in a dedicated module.

**Expected benefit:** Eliminate 1-3 DB round-trips per protected/public-dynamic request.

**Risk:** Medium — crawlers currently get real 404 from proxy; moving to page means 200 then 404. Mitigate by keeping `generateStaticParams` for known slugs.

**Priority:** Critical

---

### C.3 Duplicate Server Actions / API Routes

**Finding:** Both `app/photographer/(panel)/actions.ts` and `app/admin/actions.ts` use identical `run()` wrapper pattern:
- `revalidatePath("/photographer", "layout")` + `revalidatePath("/", "layout")` + `updateTag(PUBLIC_TAG)` on **every** mutation.
- `app/api/photographer/uploads/route.ts` does the same (lines 113-115).

**Why it wastes resources:** Cache invalidation is broadcast globally (`updateTag(PUBLIC_TAG)`) on every photographer/admin action, even when the mutation only affects one photographer's data. This triggers revalidation of **all** public pages.

**Evidence:** `app/photographer/(panel)/actions.ts:30-32`, `app/admin/actions.ts:31-33`, `app/api/photographer/uploads/route.ts:113-115`.

**Recommended correction:** Use **targeted cache tags** (e.g., `photographer:${id}`, `packages:${photographerId}`) instead of global `PUBLIC_TAG`. Next.js `cacheTag` supports granular invalidation.

**Expected benefit:** Reduce unnecessary re-renders of unrelated public pages.

**Risk:** Low — requires tag strategy design.

**Priority:** High

---

### C.4 Excessive Serverless Function Invocations

**Finding:** 
- `app/api/auth/*` routes (login, register, verify, logout, reset-password, forgot-password) — 6 separate endpoints.
- `app/api/photographer/uploads/route.ts` and `app/api/admin/uploads/route.ts` — separate upload endpoints.
- `app/og-default.png/route.tsx` — dynamic OG image generation.

**Why it wastes resources:** Each route = separate Vercel function. Auth routes could be consolidated. Upload routes share 90% logic.

**Recommended correction:** 
- Consolidate auth routes into fewer endpoints (e.g., single `/api/auth` with action parameter).
- Share upload logic via common function.

**Expected benefit:** Reduce function count, simplify deployment.

**Risk:** Low.

**Priority:** Medium

---

### C.5 Repeated Initialization of Clients/Services

**Finding:** `src/lib/supabase/server.ts:6-26` `createClient()` creates a new Supabase client **per call**. Called from:
- `lib/auth.ts:getUser()`
- `lib/rate-limit.ts:sharedRateLimit()` (fallback)
- `app/api/auth/*` routes
- `app/photographer/(panel)/actions.ts:logout()`
- `app/admin/actions.ts:logout()`
- `proxy.ts:52-65`

**Why it wastes resources:** Each call constructs client, reads cookies, sets up auth. In a single request, `getUser()` may be called multiple times (e.g., `proxy.ts` + `RoleGuard` + page).

**Evidence:** `proxy.ts:68` calls `supabase.auth.getUser()`, then `RoleGuard` → `requireRole` → `getUser()` calls again.

**Recommended correction:** Memoize `createClient()` per request using `React.cache` (Next.js 15+) or a request-scoped singleton pattern.

**Expected benefit:** Avoid duplicate cookie parsing, client construction.

**Risk:** Low.

**Priority:** High

---

### C.6 Expensive Operations on Every Page Request

**Finding:** `proxy.ts` runs JWT validation (`supabase.auth.getUser()`) on **every request** to protected routes. This is a network call to Supabase Auth.

**Evidence:** `proxy.ts:68` — `const { data } = await supabase.auth.getUser();`

**Why it wastes resources:** Supabase Auth round-trip on every admin/photographer/reviewer page navigation. Session is already in cookie; `getSession()` would be local (but less secure). The current approach is secure but costly.

**Recommended correction:** 
- Use Next.js middleware to validate session **once** and pass user info via headers to downstream.
- Or accept `getSession()` for non-sensitive pages, reserve `getUser()` for mutations.

**Expected benefit:** Eliminate Supabase Auth call on page navigations.

**Risk:** Medium — `getSession()` trusts cookie; `getUser()` validates JWT. Security trade-off.

**Priority:** High

---

## D. Database Usage

### D.1 Queries Executing Repeatedly with Identical Parameters

| Query | Locations | Cache Status |
|-------|-----------|--------------|
| `getFilterOptions()` | `FiltersBar`, `FiltersFallback`, `page.tsx` (metadata), `ServicePage`, `ServicesPage`, `ProfilePage` | `"use cache"` + `pub()` — **cached** |
| `getBanner()` | `page.tsx` (Hero), `generateMetadata` | `"use cache"` + `pub()` — **cached** |
| `getCoverage({})` | `getLinkableServices()`, `ServicesPage`, `ServicePage`, `PhotographerListingPage` | `"use cache"` + `pub()` — **cached** |
| `getProfile(slug)` | `ProfilePage` (metadata + page), `generateMetadata` | `"use cache"` + `pub()` — **cached** |

**Verdict:** Most repeated reads **are cached** via Next.js `"use cache"`. Good.

**Exception:** `FiltersBar` + `FiltersFallback` both call `getFilterOptions()` (lines 11, 18) — `FiltersFallback` is a Suspense fallback that re-fetches. **Fix:** Pass `options` as prop to fallback.

---

### D.2 Queries Fetching Data Never Used

**Finding:** `getCoverage()` (lines 397-434) returns `services`, `places`, `photographers`, `from`. Callers:
- `getLinkableServices()` → only uses `services` (line 442)
- `ServicesPage` → uses `services`, `photographers`, `from` (line 36)
- `ServicePage` → uses `photographers`, `places`, `from` (lines 53, 66-68)
- `PhotographerListingPage` → uses `photographers`, `places`, `services`, `from` (lines 83-84, 96-97)

**Why it wastes resources:** `getCoverage()` does a **full package scan** with `GROUP BY photographer, service, state, city` and post-processes in JS (lines 416-432). For `getLinkableServices()`, 90% of the work (places, photographers, from) is discarded.

**Recommended correction:** Split into `getCoverageServices()`, `getCoveragePlaces()`, etc., or add a `select` parameter.

**Expected benefit:** Reduce `getLinkableServices()` DB work by ~80%.

**Priority:** High

---

### D.3 Excessive SELECT Operations

**Finding:** Paginated listings run **two separate queries** (data + count):
- `searchPackages()` (lines 161-173): data query + count query
- `listPhotographers()` (lines 243-255): data query + count query
- `getBlogPosts()` (lines 589-603): data query + count query

**Why it wastes resources:** 2x DB round-trips per paginated page. Could use window function `count(*) OVER()`.

**Evidence:** `lib/public.ts:163-172` — separate `tx.select({ total: count() })` with identical joins/where.

**Recommended correction:** Use `sql` window function:
```sql
SELECT *, count(*) OVER() as total FROM ... LIMIT $1 OFFSET $2
```

**Expected benefit:** 50% fewer queries on listing pages.

**Risk:** Low — standard SQL pattern.

**Priority:** Medium

---

### D.4 Unnecessary COUNT Queries

**Finding:** `generateMetadata` for `/photographers` (line 8) calls `countPhotographers()` which runs a full count query. The page itself calls `listPhotographers()` which **also runs a count**.

**Evidence:** `app/(site)/photographers/page.tsx:8` + `lib/public.ts:252` — same count query twice per request.

**Recommended correction:** Share count between metadata and page via `React.cache` or pass from page to metadata (not possible in Next.js). Acceptable since both cached.

**Priority:** Low

---

### D.5 Duplicate Database Requests Across Layouts and Pages

**Finding:** `app/(site)/layout.tsx` calls `getLinkableServices()` (line 6). `app/(site)/page.tsx` calls `getLinkableServices()` via `getFilterOptions()` (line 13) and `getCoverage({})` (line 13). `app/(site)/services/page.tsx` calls `getLinkableServices()` + `getCoverage({})` (line 36).

**Why it wastes resources:** All three are `"use cache"` + `pub()` so **cached**, but cache keys differ (different async functions). Could share a single cached object.

**Recommended correction:** Create `getNavigationData()` that returns `{ services, filterOptions, coverage }` in one cached call.

**Priority:** Medium

---

### D.6 N+1 Queries

**Finding:** **No N+1 in public reads** — excellent. `withServices()` (lines 232-241) batches service names for photographer cards. `getProfileService()` batches packages, images, portfolio, reviews.

**Exception:** `getServiceShowcase()` (lines 190-209) fetches 80 packages then filters in JS — not N+1 but fetches excess.

---

### D.7 Inefficient Joins

**Finding:** `getCoverage()` (lines 401-414) joins `packages → photographers → services → cities → states` with `GROUP BY photographer, service, state, city`. This is a **heavy aggregation** on the packages table.

**Why it wastes resources:** Runs on every `getCoverage()` call. The `GROUP BY` + 5-table join is expensive. Results cached but cache miss = expensive.

**Recommended correction:** 
- Materialized view for coverage data, refreshed on `PUBLIC_TAG` invalidation.
- Or split into smaller cached queries.

**Priority:** High

---

### D.8 Repeated Aggregations

**Finding:** `getStatesWithCounts()` (lines 315-332) runs correlated subqueries per state:
```sql
cities: (select count(*) from cities c where c.state_id = states.id ...)
photographers: (select count(*) from photographers p join cities c ...)
```
This is **O(states)** subqueries.

**Recommended correction:** Single query with `GROUP BY state_id`.

**Priority:** Medium

---

### D.9 Queries Fetching Entire Tables Unnecessarily

**Finding:** `getServiceShowcase()` (line 197) `.limit(80)` — fetches 80 packages per service, then picks 4 in JS. For 10 services on homepage = 800 rows fetched.

**Why it wastes resources:** Over-fetching. The showcase needs only 4 packages (1 basic, 2 standard, 1 premium) from different photographers.

**Recommended correction:** Use window function `ROW_NUMBER() OVER (PARTITION BY photographer ORDER BY offerPrice)` to get cheapest per photographer per level in SQL.

**Priority:** High

---

### D.10 Unnecessary Database Writes

**Finding:** `app/photographer/(panel)/actions.ts:saveProfile()` (lines 62-112) updates `photographers` row **even if no fields changed**. No dirty check.

**Evidence:** Line 109: `await tx.update(photographers).set({ ...next, isProfileComplete: done.core }).where(...)`

**Recommended correction:** Compare `cur` vs `next`, only update changed fields.

**Priority:** Low

---

### D.11 Inefficient Upserts

**Finding:** `app/admin/actions.ts:setSectionActive()` (lines 312-319) uses `onConflictDoUpdate` — correct.

**Verdict:** No inefficient upserts found.

---

### D.12 Excessive Transaction Usage

**Finding:** Every `withAnon` / `withUser` call wraps in a transaction (see `with-anon.ts:11-19`, `with-user.ts:11-16`). Read-only transactions for public reads are correct (`accessMode: "read only"`).

**Verdict:** Appropriate.

---

### D.13 Queries That Could Use Caching

**Finding:** All public reads already use `"use cache"` + `cacheLife("public")` + `cacheTag(PUBLIC_TAG)`. Good.

**Exception:** `proxy.ts:publicRouteExists()` — **not cached**. Critical fix needed.

---

### D.14 Missing or Redundant Indexes

**Schema review (migration 0000):**

| Table | Indexes | Assessment |
|-------|---------|------------|
| `photographers` | `user_id`, `slug`, `status`, `state_id`, `city_id` | Good |
| `packages` | `photographer_id`, `service_id`, `status`, `level`, unique `(photographer,service,level)` | Good — but missing index on `(status, photographer_id, service_id)` for `packageWhere` |
| `package_images` | `package_id`, `(package_id, sort_order)` | Good |
| `portfolio_images` | `segment_id`, `status`, `(segment_id, sort_order)` | Good |
| `service_reviews` | `reviewer_user_id`, `photographer_id`, `service_id`, `status`, `(photographer_id, service_id)` | Good |
| `cities` | `state_id`, `is_active`, unique `(state_id, slug)` | Good |
| `states` | `slug`, `is_active` | Good |

**Missing index:** `packages` query in `packageWhere()` filters by `status='published'`, `photographer_id` (via join), `service_id` (via join), `level`, price range. A composite index on `(status, level, offerPrice)` could help the showcase query.

**Redundant:** `photographer_devices` table has indexes but **table is unused** (replaced by `photographer_phones`).

---

### D.15 Unnecessary Database Functions and Triggers

**Migration 0001 triggers:**
1. `update_updated_at_column` — 11 triggers, standard
2. `validate_package_image_count` — AFTER INSERT/DELETE on `package_images`, counts images. **Problem:** Runs on every insert/delete, does `SELECT COUNT(*)`. Could be replaced by application-level check (already done in upload API).
3. `cascade_photographer_deletion` — BEFORE DELETE on `photographers`, disables trigger, does 7 DELETEs, re-enables. **Heavy** but rare (photographer deletion).
4. `validate_package_publish_images` — BEFORE UPDATE on `packages`, checks image count on publish. **Good** — enforces constraint.

**Finding:** `validate_package_image_count` trigger is **redundant** — application enforces 1 image/package (see `MAX_PACKAGE_IMAGES = 1` in `lib/photographer.ts:14` and upload API line 88). The trigger enforces 3-5 (migration 0001 lines 72-82) which **contradicts** app logic (1 image).

**Evidence:** Migration 0000 line 143-151: `package_images` has no min constraint. Migration 0001 lines 62-91: trigger enforces 3-5. App code `MAX_PACKAGE_IMAGES = 1`.

**Recommended correction:** Remove trigger or align with app (1 image).

**Priority:** High — data inconsistency risk.

---

## E. Authentication and Session Overhead

### E.1 Repeated `getUser()` Calls

**Finding:** `getUser()` (round-trip to Supabase Auth) called in:
1. `proxy.ts:68` — every protected request
2. `lib/auth.ts:requireRole()` → `getUser()` — every `RoleGuard` (layouts)
3. `app/photographer/(panel)/actions.ts` → `requirePhotographer()` → `requireRole()` → `getUser()` — every action
4. `app/admin/actions.ts` → `requireAdmin()` → `requireRole()` → `getUser()` — every action
5. `app/api/photographer/uploads/route.ts:40` — upload endpoint
6. `app/(site)/photographers/p/[slug]/components/Reviews.tsx:22` — `WriteReview` component

**Why it wastes resources:** Same request may validate JWT 2-3 times (proxy + layout + page/action).

**Evidence:** `proxy.ts` validates, then `RoleGuard` in layout validates again, then page/action validates again.

**Recommended correction:** 
- `proxy.ts` validates and sets `x-user-id`, `x-user-role` headers.
- Downstream uses `headers().get('x-user-id')` instead of `getUser()`.
- Or memoize `getUser()` per request with `React.cache`.

**Expected benefit:** 50-66% fewer Supabase Auth calls.

**Risk:** Medium — header passing must be secure.

**Priority:** Critical

---

### E.2 Unnecessary Session Refreshes

**Finding:** `lib/supabase/server.ts:15-24` cookie `setAll` is a no-op in Server Components (caught and ignored). Session refresh happens via `proxy.ts` which calls `supabase.auth.getUser()` (validates JWT, doesn't refresh).

**Verdict:** No unnecessary refreshes. Good.

---

### E.3 Duplicate Role Verification

**Finding:** Role checked in:
- `proxy.ts:69-71` (middleware)
- `RoleGuard` → `requireRole` (layout)
- `requirePhotographer` / `requireAdmin` (actions/pages)

**Why it wastes resources:** Triple verification per request.

**Recommended correction:** Trust `proxy.ts` result via headers (see E.1).

**Priority:** Critical

---

### E.4 Repeated Profile Lookups

**Finding:** `asPhotographer()` (lib/photographer.ts:27-45) fetches photographer row **every call**:
```typescript
const [me] = await tx.select({ id, userId, status }).from(photographers).where(eq(photographers.userId, user.id))
```
Called by: `getDashboardData`, `getProfileData`, `getServicesData`, `getPortfolioData`, and every action's `run()`.

**Why it wastes resources:** Same request (e.g., dashboard page) calls `getDashboardData()` which calls `asPhotographer()`, then actions on that page also call `asPhotographer()`.

**Recommended correction:** Memoize photographer lookup per request using `React.cache` or pass `me` from layout.

**Priority:** High

---

### E.5 Authentication Checks on Public Pages

**Finding:** `proxy.ts` matcher includes `/services/:path*`, `/photographers/:path*`, `/blog/:path*`, `/:slug` (line 76). These are **public pages** but `proxy.ts` still runs `publicRouteExists()` (DB queries) on them.

**Why it wastes resources:** Public pages don't need auth, but middleware still executes DB checks for slug validation.

**Recommended correction:** Remove public routes from `proxy.ts` matcher. Keep slug validation in page components (already done via `notFound()`).

**Priority:** Critical

---

### E.6 Unnecessary Database Requests During Navigation

**Finding:** Client-side navigation (Next.js `Link`) triggers new request → `proxy.ts` runs again → DB queries again. No client-side session cache.

**Recommended correction:** Use Next.js `prefetch` (default) + cache `getUser()` result in React context for session duration.

**Priority:** Medium

---

## F. Storage and Bandwidth

### F.1 Full-Resolution Images Served Where Thumbnails Sufficient

**Finding:** `components/Photo.tsx:11-17` — `Photo` component:
- `wide=true` (hero/banner): uses Next.js image optimizer → serves resized WebP
- `wide=false` (cards): `unoptimized=true` → serves **original R2 image (up to 2400px)** at card size (~400px)

**Evidence:** `lib/image.ts:25-26` — upload resizes to `MAX_EDGE = 2400`. `Photo.tsx:15` — card images use `unoptimized={!optimize}` where `optimize = wide && own(src)`.

**Why it wastes bandwidth:** Card images download 2400px WebP (~200-500KB) but display at 400px. 6-10x bandwidth waste.

**Recommended correction:** 
- Generate thumbnails at upload (e.g., 400px, 800px variants).
- Or use Next.js image optimizer for all `own(src)` images (remove `wide` condition).

**Expected benefit:** 60-80% image bandwidth reduction on listing pages.

**Risk:** Low — Next.js optimizer handles it.

**Priority:** High

---

### F.2 Repeated Image Downloads

**Finding:** Same photographer logo/banner appears on multiple cards (homepage, search, profile). No `Cache-Control` optimization beyond R2 default.

**Evidence:** `lib/r2.ts:51` — `CacheControl: "public, max-age=31536000, immutable"` — good, 1 year.

**Verdict:** Browser caching works. Good.

---

### F.3 Unnecessary Image Transformations

**Finding:** Upload pipeline: `processImage()` → sharp resize to 2400px → WebP quality 82 → R2. No thumbnails generated.

**Recommended correction:** Generate 2-3 variants at upload (thumbnail, card, full) and store all. Use `srcset` in `Photo` component.

**Priority:** High

---

### F.4 Images Loaded But Never Viewed

**Finding:** Homepage loads hero banner (priority), then 4 package images per service × ~4 services = ~16 images, plus featured photographers (8), plus city strip logos. Many below fold.

**Evidence:** `app/(site)/page.tsx` — `Hero` has `priority`, others don't. `Photo` component doesn't add `loading="lazy"` explicitly (Next.js `Image` does by default for non-priority).

**Verdict:** Next.js `Image` lazy-loads by default. Good.

---

### F.5 Images Without Lazy Loading

**Finding:** `Photo` component uses `fill` + `unoptimized` for cards. Next.js `Image` with `unoptimized` **does not lazy-load** automatically.

**Evidence:** `Photo.tsx:15` — `<Image ... unoptimized={!optimize} ... />`. When `unoptimized=true`, no lazy loading.

**Recommended correction:** Add `loading="lazy"` explicitly for non-priority images.

**Priority:** High

---

### F.6 Duplicate Image Assets

**Finding:** Photographer profile photo, logo, banner — three separate uploads. Often same image uploaded to multiple slots.

**Recommended correction:** Allow reusing uploaded image across slots (reference by key).

**Priority:** Low

---

### F.7 Excessive Image Transfer Sizes

**Finding:** 2400px WebP at quality 82 = ~300-600KB per image. Homepage = 20+ images = 6-12MB potential transfer.

**Recommended correction:** Thumbnails + responsive images (see F.1, F.3).

**Priority:** High

---

### F.8 Unnecessary R2 Requests

**Finding:** `purgeUrls()` (lib/r2.ts:63-65) called after every delete/update. Best-effort, fires-and-forgets. Good.

**Verdict:** No unnecessary requests.

---

### F.9 Storage Files No Longer Referenced

**Finding:** `scripts/r2-orphans.mjs` exists — detects orphans. Admin `unused()` function (admin/actions.ts:52-65) checks before purge. Good.

**Verdict:** Orphan cleanup mechanism exists.

---

## G. Frontend and Browser Resource Usage

### G.1 Unnecessary JavaScript Execution

**Finding:** `components/SearchFilters.tsx` is a **client component** (`"use client"`). It manages local `state` for city dropdown (dependent on state). This is appropriate.

**Verdict:** Minimal client JS. Good.

---

### G.2 Components Rendering Repeatedly

**Finding:** `FiltersBar` + `FiltersFallback` both render `SearchFilters` with same `options`. `FiltersFallback` is Suspense fallback — re-fetches `getFilterOptions()`.

**Evidence:** `components/FiltersBar.tsx:11` vs line 18.

**Recommended correction:** Pass `options` to `FiltersFallback` as prop.

**Priority:** Low

---

### G.3 Unnecessary Client Components

**Finding:** Only client components found:
- `SearchFilters` (needs interactivity)
- `RichTextEditor` (Tiptap)
- `Modal` (portal)
- `Photo` (Next.js Image — client)
- `MobileMenu` (state)

**Verdict:** Appropriate. Most UI is RSC.

---

### G.4 Heavy Dependencies Loaded on Unrelated Routes

**Finding:** `@tiptap/*` (rich text editor) only used in admin CMS pages. `sharp` only in `lib/image.ts` (server-only). `marked` only in `CmsViews` (server).

**Verdict:** No client bundle pollution. Good.

---

### G.5 Repeated Event Listeners

**Finding:** No manual event listeners found. React handles.

---

### G.6 Excessive Browser Network Requests

**Finding:** Homepage makes requests for:
- HTML (streamed)
- CSS (inlined via `experimental.inlineCss`)
- JS (shared chunks)
- Images (20+ from R2)
- No API calls (all data in HTML via RSC)

**Verdict:** Good — no waterfall API calls.

---

### G.7 Unnecessary Polling

**Finding:** No polling found. Good.

---

### G.8 Unused Dependencies

**Finding:** `package.json` dependencies all used:
- `@aws-sdk/client-s3` → `lib/r2.ts`
- `@supabase/ssr` → `lib/supabase/server.ts`, `proxy.ts`
- `@supabase/supabase-js` → auth routes
- `@tiptap/*` → admin CMS
- `drizzle-orm` → all DB access
- `postgres` → `db/index.ts`
- `sharp` → `lib/image.ts`
- `marked` → `lib/rich-text.ts`

**Verdict:** Clean.

---

### G.9 Duplicate CSS and Assets

**Finding:** Tailwind CSS inlined (10KB gzipped per `next.config.ts:26`). No duplicate CSS files.

---

### G.10 Excessive Hydration

**Finding:** Only interactive components hydrate: `SearchFilters`, `MobileMenu`, `Modal`, `RichTextEditor`. Homepage hero, cards, lists are static HTML.

**Verdict:** Minimal hydration. Good.

---

## H. Background Tasks and Automatic Executions

### H.1 Scheduled Jobs / Cron Jobs

**Finding:** **None found.** No `vercel.json` with crons, no `cron` in `package.json`, no background worker code.

**Verdict:** No unnecessary background executions.

---

### H.2 Automatic Polling

**Finding:** None.

---

### H.3 Repeated Data Synchronization

**Finding:** None.

---

### H.4 Background Processes

**Finding:** None.

---

### H.5 Webhooks

**Finding:** None in codebase. Supabase Auth webhooks (signup trigger) handled by DB trigger `assign_default_role` (migration 0007).

---

### H.6 Automatic Cache Refreshes

**Finding:** `cacheLife("public")` with `stale: 300, revalidate: 3600, expire: 86400` (next.config.ts:31) means:
- Stale after 5 min → background revalidate
- Revalidate every 1 hour
- Expire after 1 day

**Why it wastes resources:** Popular pages revalidate **every hour** even if no data changed. `updateTag(PUBLIC_TAG)` on every mutation also triggers immediate revalidation.

**Recommended correction:** Increase `revalidate` to 24h for stable content (master data, homepage sections). Use `updateTag` only for truly changed data (granular tags).

**Priority:** Medium

---

### H.7 Unnecessary Retries

**Finding:** `lib/r2.ts:75-79` `purgeKeys` retries on error (logs only). `lib/rate-limit.ts:50` cleanup runs 1% of requests. Good.

---

### H.8 Repeated Upload or Cleanup Operations

**Finding:** Upload API purges old profile image after commit (line 112). Good — only when replaced.

---

## I. API and External Service Usage

### I.1 Supabase API Calls

| Endpoint | Calls/Request | Optimization |
|----------|---------------|--------------|
| `auth.getUser()` | 2-3 (proxy + layout + action) | **Critical** — memoize per request |
| `auth.signInWithPassword` | 1 (login) | OK |
| `auth.signUp` | 1 (register) | OK |
| `auth.signOut` | 1 (logout) | OK |
| `auth.updateUser` | 1 (email/password change) | OK |
| Database (via Drizzle) | 10-20 (cached) | OK — cached |

---

### I.2 SendPulse Email Calls

**Finding:** **Not found in codebase.** No email sending code visible. May be handled by Supabase Auth (magic link/OTP).

---

### I.3 Cloudflare R2 Requests

| Operation | Frequency | Optimization |
|-----------|-----------|--------------|
| `putImage` | Per upload | OK |
| `deleteKey` | Per delete + purge | OK |
| `publicUrl` | Per image render | OK (string concat) |

**Verdict:** Minimal R2 API calls.

---

### I.4 Vercel Function Calls

**Finding:** 6 auth routes + 2 upload routes + 1 OG image + middleware = 10 functions. Consolidation possible (see C.4).

---

### I.5 External API Requests

**Finding:** None besides Supabase and R2.

---

## J. Database Schema and Technical Debt

### J.1 Unused Tables

| Table | Status | Evidence |
|-------|--------|----------|
| `photographer_devices` | **Unused** | Replaced by `photographer_phones` (migration 0012). No references in `src/**/*.ts`. FKs, indexes, triggers exist. |
| `user_roles` | **Unused** | Created in migration 0004 but `is_admin()` still queries `auth.users` (migration 0007). No code reads `user_roles`. |

**Recommended correction:** Drop `photographer_devices` and `user_roles` tables, their indexes, FKs, and triggers.

**Priority:** Medium (cleanup)

---

### J.2 Unused Columns

| Table | Column | Evidence |
|-------|--------|----------|
| `photographers` | `email` | Set on profile creation but never used (contact via user auth email). `phone`/`whatsapp` used. |
| `homepage_featured_items` | `title`, `description`, `link_url` | Only `image_url` and `photographer_id` used in `getFeaturedPhotographers()`. |
| `packages` | `price` | Legacy? `basePrice` and `offerPrice` used. `price` = `offerPrice` on create (actions.ts:221). |
| `services` | `description` | Used in `ServicesPage` and `ServicePage` — actually used. |

**Priority:** Low

---

### J.3 Unused Indexes

**Finding:** All indexes on `photographer_devices` and `user_roles` are unused (tables unused).

---

### J.4 Redundant Database Functions

| Function | Issue |
|----------|-------|
| `validate_package_image_count()` | Enforces 3-5 images; app allows 1. Contradiction. |
| `sync_user_role()` | Created but trigger on `auth.users` **not created** (commented). `is_admin()` doesn't use it. |
| `is_admin()` | Two versions: migration 0002 (uses `raw_user_meta_data`) and 0007 (uses `raw_app_meta_data`). 0007 wins. |

**Recommended correction:** Remove `validate_package_image_count` trigger, drop `sync_user_role` function, keep only 0007 `is_admin`.

**Priority:** High

---

### J.5 Redundant Triggers

- `validate_package_image_count_trigger` — redundant (see J.4)
- `cascade_photographer_deletion_trigger` — heavy but used (photographer deletion)
- `validate_package_publish_images_trigger` — needed
- `update_updated_at_column` ×11 — standard
- `assign_default_role_trigger` — needed
- `guard_photographer_privileged_columns_trigger` — needed

---

### J.6 Unused Server Actions

**Finding:** All actions in `photographer/(panel)/actions.ts` and `admin/actions.ts` are used. No dead code.

---

### J.7 Dead Code

**Finding:** `photographer_devices` table + related code in migrations only. No TS references.

---

### J.8 Unused Dependencies

**Finding:** None (see G.8).

---

### J.9 Duplicated Utility Functions

**Finding:** `slugify` defined in:
- `lib/admin.ts:14`
- `lib/photographer-profile.ts:8`

**Recommended correction:** Move to shared `lib/slugify.ts`.

**Priority:** Low

---

### J.10 Outdated Code Paths

**Finding:** `photographer_devices` migration path (0000 → 0012 `photographer_phones`) left dead table.

---

## K. Scalability and Resource Consumption

### K.1 Scenario Analysis

Assumptions:
- 1 photographer ≈ 3 services × 3 packages = 9 packages
- 1 package ≈ 1 image
- 1 photographer ≈ 3 portfolio segments × 10 images = 30 portfolio images
- Homepage: 14 cached DB calls, 20+ images
- Listing page: 2-3 cached DB calls, 12-20 images
- Profile page: 3-4 cached DB calls, 10-20 images

| Traffic Level | Daily Visitors | Est. Daily Pageviews | DB Reads (cache hit) | DB Reads (cache miss) | Vercel Functions | R2 Requests | Bandwidth |
|---------------|----------------|---------------------|---------------------|----------------------|------------------|-------------|-----------|
| **100** | 100 | 500 | ~1,500 | ~500 (cold) | 500 | 10,000 | ~500 MB |
| **1,000** | 1,000 | 5,000 | ~15,000 | ~500 | 5,000 | 100,000 | ~5 GB |
| **10,000** | 10,000 | 50,000 | ~150,000 | ~500 | 50,000 | 1,000,000 | ~50 GB |
| **100,000** | 100,000 | 500,000 | ~1.5M | ~500 | 500,000 | 10,000,000 | ~500 GB |

**Key observations:**
- **Cache hits dominate** — `"use cache"` + `cacheLife("public")` means DB load is nearly constant regardless of traffic.
- **Vercel function executions = pageviews** (each page = function invocation). At 100K visitors, 500K functions/day = ~$10-20/day on Vercel Pro.
- **R2 requests = images × pageviews**. At 100K visitors, 10M R2 GETs/month = ~$0.40 (Class B) + bandwidth.
- **Bandwidth** is the cost driver at scale (500 GB/month at 100K visitors ≈ $40-80 on R2/CDN).
- **Supabase Auth calls** = 2-3 × protected pageviews. At 10K photographers/admins, negligible.

### K.2 Bottlenecks at Scale

1. **`proxy.ts` DB queries on every request** — at 500K pageviews, 1-3M extra DB reads/day. **Fix: Critical.**
2. **Global `PUBLIC_TAG` invalidation** — every photographer action invalidates all public pages. At 100 photographers editing daily, constant revalidation storm. **Fix: High.**
3. **`getCoverage()` heavy aggregation** — cache miss = expensive query. **Fix: High.**
4. **Full-res images on cards** — bandwidth scales linearly. **Fix: High.**
5. **Duplicate `getUser()` calls** — Supabase Auth rate limits. **Fix: Critical.**

### K.3 Unknowns

- Actual cache hit rate (depends on `updateTag` frequency)
- Supabase Auth rate limits under load
- Vercel function cold start frequency
- R2 Class A operation costs at scale

---

## L. Optimization Opportunities (Detailed)

### L.1 Critical Priority

| # | File/Function | Evidence | Current Behaviour | Why It Wastes | Recommended Correction | Expected Benefit | Risk |
|---|---------------|----------|-------------------|---------------|------------------------|------------------|------|
| 1 | `proxy.ts:23-38` `publicRouteExists()` | Runs on every request to protected + public dynamic routes | 1-3 `withAnon` DB transactions per request | Adds latency + DB load before any response | Remove slug validation from proxy; keep only auth check. Validate slugs in page components (already done). | Eliminate 1-3 DB round-trips/request | Medium (crawler 404 behavior) |
| 2 | `lib/auth.ts:20-24` `getUser()` + `proxy.ts:68` | Called in proxy, RoleGuard, actions, pages | 2-3 Supabase Auth calls/request | Network round-trip to Supabase Auth | Memoize `getUser()` per request with `React.cache`; pass user via headers from proxy | 50-66% fewer Auth calls | Low |
| 3 | `app/photographer/(panel)/actions.ts:30-32` + `app/admin/actions.ts:31-33` | `updateTag(PUBLIC_TAG)` on every mutation | Global cache invalidation on any photographer/admin action | Triggers revalidation of ALL public pages | Use granular cache tags: `photographer:${id}`, `packages:${photographerId}`, `services:${serviceId}` | Reduce unnecessary re-renders by 90%+ | Low |
| 4 | `lib/public.ts:440-444` `getLinkableServices()` | Calls `getCoverage({})` which scans all packages | Full package aggregation for just service list | 90% of `getCoverage()` work discarded | Create `getLinkableServices()` that queries `services` + `packages` semi-join directly | 80% less DB work for nav | Low |
| 5 | `lib/public.ts:190-209` `getServiceShowcase()` | Fetches 80 packages/service, filters in JS | Over-fetch + JS filtering | 20x more rows than needed | Use window function to get cheapest per photographer per level in SQL | 95% fewer rows fetched | Low |

### L.2 High Priority

| # | File/Function | Evidence | Current Behaviour | Why It Wastes | Recommended Correction | Expected Benefit | Risk |
|---|---------------|----------|-------------------|---------------|------------------------|------------------|------|
| 6 | `components/Photo.tsx:15` | `unoptimized={!optimize}` for cards | Serves 2400px WebP at card size | 6-10x bandwidth waste | Enable Next.js optimizer for all `own(src)` images; generate thumbnails at upload | 60-80% image bandwidth reduction | Low |
| 7 | `lib/public.ts:397-434` `getCoverage()` | Heavy 5-table join + GROUP BY + JS grouping | Full package aggregation on every call | Expensive cache miss; duplicated work | Materialized view refreshed on `PUBLIC_TAG`; or split into smaller cached queries | Faster cache misses, less DB load | Medium |
| 8 | `lib/public.ts:315-332` `getStatesWithCounts()` | Correlated subqueries per state | O(states) subqueries | Unnecessary repeated scans | Single query with `GROUP BY state_id` | 1 query vs 30+ | Low |
| 9 | `lib/public.ts:161-173` `searchPackages()` + `243-255` `listPhotographers()` | Separate count + data queries | 2x queries per paginated page | Double DB round-trips | Window function `count(*) OVER()` | 50% fewer listing queries | Low |
| 10 | `lib/photographer.ts:27-45` `asPhotographer()` | Fetches photographer row every call | Repeated `select ... where user_id = ?` | Same request fetches multiple times | Memoize with `React.cache` per request | Eliminate duplicate photographer lookups | Low |
| 11 | `supabase/migrations/0001...` `validate_package_image_count` trigger | Enforces 3-5 images; app uses 1 | Trigger runs on every insert/delete | Contradicts app logic; wasted CPU | Remove trigger or align to 1 image | Consistency, less trigger overhead | Low |

### L.3 Medium Priority

| # | File/Function | Evidence | Current Behaviour | Why It Wastes | Recommended Correction | Expected Benefit | Risk |
|---|---------------|----------|-------------------|---------------|------------------------|------------------|------|
| 12 | `next.config.ts:31` `cacheLife` | `stale: 300, revalidate: 3600` | Hourly revalidation of all public pages | Thundering herd on popular pages | Increase `revalidate` to 86400 (1 day) for stable content; use granular tags | Fewer background revalidations | Low |
| 13 | `components/FiltersBar.tsx:11,18` | `FiltersBar` + `FiltersFallback` both call `getFilterOptions()` | Fallback re-fetches same data | Duplicate cache read | Pass `options` prop to `FiltersFallback` | 1 fewer cache read per filter render | Low |
| 14 | `app/(site)/page.tsx:36-80` | 14+ async components | 14 separate cached DB transactions | Cold start = 14 round-trips | Consolidate into 1-2 cached data fetches | Faster cold start | Low |
| 15 | `lib/supabase/server.ts:6-26` `createClient()` | New client per call | Cookie parsing, client construction per call | Duplicate work per request | Memoize per request with `React.cache` | Less overhead | Low |
| 16 | `app/api/auth/*` routes | 6 separate endpoints | 6 Vercel functions | More functions to deploy/monitor | Consolidate to 2-3 endpoints | Simpler deployment | Low |
| 17 | `supabase/migrations/0004...` `user_roles` table | Created but never used | Dead table, indexes, triggers | Storage, migration clutter | Drop table and related objects | Cleanup | Low |
| 18 | `supabase/migrations/0000...` `photographer_devices` table | Replaced by `photographer_phones` | Dead table, indexes, FKs | Storage, migration clutter | Drop table and related objects | Cleanup | Low |

### L.4 Low Priority

| # | File/Function | Evidence | Current Behaviour | Why It Wastes | Recommended Correction | Expected Benefit | Risk |
|---|---------------|----------|-------------------|---------------|------------------------|------------------|------|
| 19 | `lib/admin.ts:14` + `lib/photographer-profile.ts:8` | Duplicate `slugify` | Two copies | Maintenance burden | Shared utility | Cleaner code | None |
| 20 | `lib/r2.ts:32-33` `objectKey()` | `crypto.randomUUID()` per upload | Prevents deduplication | Same image uploaded twice = two objects | Optional: content-addressable keys | Storage dedup | Low |
| 21 | `app/photographer/(panel)/actions.ts:109` `saveProfile()` | Updates row even if unchanged | No dirty check | Unnecessary write | Compare before update | Fewer DB writes | Low |

---

## M. Prioritized Implementation Plan

### Phase 1: Quick Wins (1-2 days each, high impact, low risk)

| Task | Files | Effort | Impact |
|------|-------|--------|--------|
| 1. Remove `proxy.ts` slug validation (`publicRouteExists`) | `proxy.ts`, `lib/resolve.ts` | 2 hrs | Critical — eliminates DB queries on every request |
| 2. Memoize `getUser()` per request | `lib/auth.ts`, `lib/supabase/server.ts` | 2 hrs | Critical — 50% fewer Supabase Auth calls |
| 3. Fix `Photo` component to optimize card images | `components/Photo.tsx`, `lib/image.ts` | 4 hrs | High — 60-80% bandwidth savings |
| 4. Replace global `PUBLIC_TAG` with granular tags | `app/photographer/(panel)/actions.ts`, `app/admin/actions.ts`, `app/api/photographer/uploads/route.ts`, `lib/public.ts` | 1 day | High — stops revalidation storms |
| 5. Split `getCoverage()` for `getLinkableServices()` | `lib/public.ts` | 4 hrs | High — 80% less DB work for nav |
| 6. Fix `getServiceShowcase()` to use window function | `lib/public.ts` | 4 hrs | High — 95% fewer rows fetched |
| 7. Remove `validate_package_image_count` trigger | Supabase migration | 1 hr | High — removes contradiction |
| 8. Pass `options` to `FiltersFallback` | `components/FiltersBar.tsx` | 30 min | Low — eliminates duplicate fetch |

### Phase 2: Architectural Improvements (3-5 days each, high impact, medium risk)

| Task | Files | Effort | Impact |
|------|-------|--------|--------|
| 9. Consolidate homepage data fetching | `app/(site)/page.tsx`, `lib/public.ts` | 2 days | Medium — faster cold start |
| 10. Use window functions for paginated counts | `lib/public.ts` (`searchPackages`, `listPhotographers`, `getBlogPosts`) | 2 days | Medium — 50% fewer listing queries |
| 11. Materialized view for `getCoverage()` | Supabase migration + `lib/public.ts` | 3 days | Medium — faster cache misses |
| 12. Memoize photographer lookup in `asPhotographer()` | `lib/photographer.ts` | 1 day | Medium — eliminates duplicate lookups |
| 13. Generate image thumbnails at upload | `lib/image.ts`, `app/api/photographer/uploads/route.ts`, `components/Photo.tsx` | 3 days | High — enables responsive images |
| 14. Consolidate auth routes | `app/api/auth/*` | 2 days | Low — simpler deployment |

### Phase 3: Cleanup & Polish (1-2 days each, low impact, low risk)

| Task | Files | Effort | Impact |
|------|-------|--------|--------|
| 15. Drop `photographer_devices` table | Supabase migration | 1 hr | Cleanup |
| 16. Drop `user_roles` table | Supabase migration | 1 hr | Cleanup |
| 17. Deduplicate `slugify` | `lib/admin.ts`, `lib/photographer-profile.ts` | 30 min | Cleanup |
| 18. Increase `cacheLife` revalidate for stable content | `next.config.ts` | 30 min | Medium — fewer background revalidations |
| 19. Add dirty check to `saveProfile()` | `app/photographer/(panel)/actions.ts` | 1 hr | Low — fewer writes |
| 20. Add `loading="lazy"` to non-priority images | `components/Photo.tsx` | 30 min | Medium — better Core Web Vitals |

---

## N. Summary of Measured Facts vs. Estimates

| Category | Measured (Code Evidence) | Estimated (Projection) |
|----------|--------------------------|------------------------|
| `proxy.ts` DB queries/request | 1-3 (code path) | 1-3M extra reads/day at 100K visitors |
| `getUser()` calls/request | 2-3 (code path) | 2-3M Auth calls/day at 100K visitors |
| Homepage async components | 14 (counted) | 14 DB transactions cold start |
| `getCoverage()` rows scanned | All packages (SQL) | Full table scan on cache miss |
| Card image size | 2400px (code) | 6-10x bandwidth vs needed |
| Global cache invalidation | Every mutation (code) | Revalidation storm at scale |
| Unused tables | 2 (`photographer_devices`, `user_roles`) | Storage + migration debt |
| Trigger contradiction | 3-5 vs 1 image (code vs migration) | Data integrity risk |

---

## O. Conclusion

PhonePhotography.in is **well-built** with strong security, good caching strategy, and minimal frontend bloat. The primary efficiency gains come from:

1. **Eliminating `proxy.ts` database queries** on every request (Critical)
2. **Memoizing authentication** per request (Critical)  
3. **Granular cache invalidation** instead of global `PUBLIC_TAG` (High)
4. **Optimizing card images** via Next.js image optimizer (High)
5. **Fixing `getCoverage()`/`getServiceShowcase()` over-fetching** (High)

These five changes would reduce:
- **Database load** by ~40-60% (eliminating proxy queries, duplicate auth, over-fetching)
- **Vercel function duration** by ~20-30% (fewer DB round-trips)
- **Bandwidth costs** by ~60-80% (image optimization)
- **Cache revalidation storms** by ~90% (granular tags)

All while preserving security, functionality, and reliability.

**Recommended next step:** Start with Phase 1 quick wins — they address the highest-impact issues with minimal risk and effort.