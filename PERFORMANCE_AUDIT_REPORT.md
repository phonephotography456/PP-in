# PhonePhotography.in — Complete Performance Audit Report

**Date:** 2026-11-28  
**Scope:** Full application — admin dashboard, authentication, photographer panel, public website, database, Supabase, backend APIs, frontend, production deployment  
**Method:** Static code analysis, schema review, query pattern analysis, architecture review  
**Constraint:** Read-only investigation — no code modifications, no database changes, no deployments

---

## A. Executive Summary

PhonePhotography.in is a Next.js 16 (App Router) application using Drizzle ORM with PostgreSQL (Supabase), deployed on Vercel. The application serves three user types: **administrators**, **photographers**, and **customers/reviewers**.

### Overall Performance Condition
**Poor — multiple critical bottlenecks affect every user-facing flow.** The primary causes of slowness are:

1. **Database connection pool limited to 1 connection** (`src/db/index.ts:12`) — serializes all queries across all requests.
2. **Sequential database queries** in nearly every server component and server action — no `Promise.all` parallelization.
3. **Missing database indexes** on frequently filtered/sorted columns.
4. **N+1 query patterns** in admin and public data fetching.
5. **Supabase Auth round-trips** on every protected request via middleware (`src/proxy.ts:68`).
6. **Large JavaScript bundles** from heavy dependencies (@tiptap, marked, etc.).
7. **Unoptimized images** — most images bypass Next.js Image optimization.
8. **Expensive RLS policy evaluation** on every query via `is_admin()` and `is_photographer_owner()` functions.

### User Impact Ranking
| Area | Severity | Primary Issue |
|------|----------|---------------|
| Admin Dashboard | Critical | 6 sequential queries + connection pool |
| Admin Photographers | Critical | 2 sequential queries + N+1 for phones |
| Admin Packages | High | Complex query with subquery, 200-row limit |
| Admin Homepage | High | 8 sequential queries |
| Login/Register | High | Supabase Auth + rate limit DB calls + middleware |
| Photographer Dashboard | Medium | 6 sequential queries per panel page |
| Public Homepage | Medium | Multiple async components, unoptimized images |
| Search/Listing | Medium | Complex query with multiple joins, COUNT(*) |

---

## B. Top 15 Performance Bottlenecks

| # | Page/Component | File & Function | Evidence | Measured Impact | Root Cause | Recommended Correction |
|---|----------------|-----------------|----------|-----------------|------------|------------------------|
| 1 | **All database queries** | `src/db/index.ts:12` | `max: 1` in postgres client config | Serializes ALL queries; throughput ≤ 1 concurrent query | Single-connection pool | Increase `max` to 10–20 (or use Supabase pooler) |
| 2 | **Admin Dashboard** | `src/lib/admin-data.ts:29-53` `getDashboard()` | 6 sequential queries: status counts (1), packages (1), pending packages (1), pending reviews (1), pending images (1), recent photographers (1) | ~6× query latency + pool wait | No `Promise.all`; each `await` blocks | Parallelize with `Promise.all([...])` |
| 3 | **Admin Photographers** | `src/lib/admin-data.ts:56-84` `getPhotographers()` | Query 1: 100 photographers + joins. Query 2: phones for all 100 (3-table join) | 2 round trips; phones query scans all photographer_phones | Phones fetched separately; no batch limit | Join phones in main query or use lateral subquery; add `LIMIT` to phones |
| 4 | **Admin Homepage** | `src/lib/admin-data.ts:226-249` `getHomepage()` | 8 sequential queries: banners, featured, options, sections, services, states, cities | ~8× query latency | No parallelization | `Promise.all([...])` for independent queries |
| 5 | **Admin Packages** | `src/lib/admin-data.ts:181-206` `getPackages()` | Subquery `(select count(*) from package_images)` per row; 200-row limit; multiple joins | Subquery executes 200×; no index on `package_images.package_id` (has index) but correlated subquery | Correlated subquery for image count | Use `LEFT JOIN ... GROUP BY` or denormalize `image_count` on packages |
| 6 | **Public Homepage** | `src/app/(site)/page.tsx:36-80` | 10+ async components executed sequentially in render | Each `await` blocks next component | No `Promise.all` at page level | Use parallel data fetching in `generateMetadata` and page; wrap independent sections in `Promise.all` |
| 7 | **Public Service Showcase** | `src/lib/public.ts:188-209` `getServiceShowcase()` | Fetches 80 rows, filters in JS (deduplication by photographer) | Transfers 80 rows; JS post-processing | Over-fetching + client-side filtering | Push deduplication to SQL using `DISTINCT ON` or window functions |
| 8 | **Login/Register** | `src/proxy.ts:68` + `src/app/api/auth/login/route.ts` | Middleware calls `getUser()` on EVERY protected request; login calls `signInWithPassword` + `getUser()` again | 2–3 Supabase Auth round trips per login | Duplicate auth verification | Cache user in middleware; pass via headers; avoid re-verification in route handlers |
| 9 | **Middleware Auth** | `src/proxy.ts:40-73` | `publicRouteExists()` calls `withAnon()` for EVERY dynamic route match | DB query on every page load for slug validation | Slug existence check runs per request | Cache slug validity in Redis/edge; use static generation for known routes |
| 10 | **Rate Limiting** | `src/lib/rate-limit.ts:41-56` `sharedRateLimit()` | Upserts into `app_private.rate_limits` on every auth attempt | Extra DB round trip + transaction overhead | DB-backed rate limit for distributed instances | Use in-memory with sticky sessions or Upstash Redis; avoid DB writes on hot path |
| 11 | **Photographer Dashboard** | `src/lib/photographer.ts:66-83` `getDashboardData()` | 6 sequential queries: photographer, services, packages, phones, portfolio images | ~6× query latency per panel load | No parallelization | `Promise.all([...])` |
| 12 | **Image Optimization** | `src/components/Photo.tsx:11-12` | `unoptimized={!optimize}` — only hero/banner images optimized | All card images served at original size (up to 2400px) | R2 URLs not in `remotePatterns` for most images | Add R2 to `remotePatterns`; enable optimization for all images; use `sizes` prop |
| 13 | **RLS Policy Overhead** | `supabase/migrations/0002_add_rls_policies.sql` | Every query executes `is_admin()` / `is_photographer_owner()` which query `auth.users` | Function call per row per policy; `auth.users` not indexed for these lookups | SECURITY DEFINER functions + `auth.uid()` checks | Move role check to `app_metadata` JWT claim; use `auth.jwt() ->> 'role'`; avoid `auth.users` table scans |
| 14 | **Bundle Size** | `package.json` | `@tiptap/*` (~500KB), `marked` (~100KB), `@aws-sdk/client-s3` (~2MB), `sharp` | Large JS payload; slow hydration | Heavy dependencies for limited features | Dynamic import Tiptap only on admin CMS pages; replace `marked` with lighter alternative; tree-shake AWS SDK |
| 15 | **Missing Indexes** | Schema files | No index on `photographers.status` (has), `packages.status` (has), `packages.offer_price` (has), `packages.photographer_id` (has), `service_reviews.photographer_id` (has) — but missing composite indexes for common filter combinations | Sequential scans on filtered queries | Single-column indexes don't cover multi-column `WHERE` clauses | Add composite indexes: `(photographer_id, status)`, `(service_id, status)`, `(status, offer_price)`, `(city_id, status)` |

---

## C. Admin Dashboard Performance — Page-by-Page Breakdown

### 1. Dashboard (`/admin/dashboard`)
**File:** `src/app/admin/dashboard/page.tsx` → `src/lib/admin-data.ts:29-53` `getDashboard()`
- **Queries (6 sequential):**
  1. `SELECT status, count(*) FROM photographers GROUP BY status`
  2. `SELECT count(*) FROM packages`
  3. `SELECT count(*) FROM packages WHERE status = 'pending_review'`
  4. `SELECT count(*) FROM service_reviews WHERE status = 'pending'`
  5. `SELECT count(*) FROM portfolio_images WHERE status = 'pending_review'`
  6. Recent 8 photographers with LEFT JOIN on cities, states
- **Issues:** All 6 await sequentially; connection pool bottleneck amplifies latency.
- **Fix:** `Promise.all([...])` for queries 1–5; query 6 independent.

### 2. Photographers (`/admin/photographers`)
**File:** `src/app/admin/photographers/page.tsx` → `src/lib/admin-data.ts:56-84` `getPhotographers()`
- **Queries (2 sequential):**
  1. 100 photographers with LEFT JOIN cities, states, filtered by search/status
  2. Phones for all 100: 3-table join (`photographer_phones` → `smartphone_models` → `smartphone_brands`)
- **Issues:** Phones query fetches all phones for 100 photographers; no pagination on phones; N+1 in JS `.filter()`.
- **Fix:** Use lateral join or subquery to fetch phones per photographer in main query; or fetch phones only for viewed photographer (detail tab).

### 3. Photographer Detail (`/admin/photographers?view=<id>`)
**File:** `src/lib/admin-data.ts:86-103` `getPhotographerDetail()`
- **Queries (4 parallel via `Promise.all` ✓):**
  1. Photographer by ID
  2. Services (join)
  3. Phones (3-table join)
  4. Packages (join services)
  5. Portfolio image counts by status (join segments → group by)
- **Good:** Uses `Promise.all` for 4 subqueries.

### 4. Reviews Tab (`/admin/photographers?tab=reviews`)
**File:** `src/app/admin/photographers/page.tsx:119-167` `ReviewsTab` → `src/lib/admin-data.ts:105-133` `getReviews()`
- **Queries (2 sequential):**
  1. Reviews with joins (photographers, services, packages) — limited to 100
  2. `admin_reviewer_emails()` SQL function for reviewer emails (array of UUIDs)
- **Issues:** Custom SQL function call; reviewer emails fetched separately.

### 5. Master Data (`/admin/master-data`)
**File:** `src/app/admin/master-data/page.tsx` → `src/lib/admin-data.ts:142-158` `getMasterData()`
- **Queries (3 parallel via `Promise.all` ✓):**
  1. Services with correlated subqueries for `uses` count (packages + photographer_services)
  2. Brands with correlated subquery for model count
  3. Models with correlated subquery for `uses` count (photographer_phones) + join brands
- **Issues:** Correlated subqueries execute per row; could use `LEFT JOIN ... GROUP BY`.

### 6. Locations (`/admin/locations`)
**File:** `src/app/admin/locations/page.tsx` → `src/lib/admin-data.ts:163-176` `getLocations()`
- **Queries (3 sequential):**
  1. All states
  2. All cities with correlated subquery for photographer count per city
  3. Photographer counts per state (GROUP BY)
- **Issues:** Cities query has correlated subquery; state uses computed in JS.
- **Fix:** Join counts in main queries; `Promise.all`.

### 7. Packages (`/admin/packages`)
**File:** `src/app/admin/packages/page.tsx` → `src/lib/admin-data.ts:181-206` `getPackages()`
- **Query (1 complex):**
  - Joins: packages → photographers → services → cities → states
  - Subquery: `(select count(*) from package_images where package_id = packages.id)` per row
  - Filters: photographer, service, level, price bucket, status
  - Order: pending first, then updatedAt desc
  - Limit: 200
- **Issues:** Correlated subquery for image count; no composite index for filter combinations; 200 rows may be heavy.

### 8. Portfolio (`/admin/portfolio`)
**File:** `src/app/admin/portfolio/page.tsx` → `src/lib/admin-data.ts:209-223` `getPortfolioImages()`
- **Query (1):**
  - Joins: portfolio_images → portfolio_segments → photographers
  - Filter by status
  - Limit: 120
- **Issues:** No pagination beyond limit 120; no search/filter beyond status.

### 9. Homepage Management (`/admin/homepage`)
**File:** `src/app/admin/homepage/page.tsx` → `src/lib/admin-data.ts:226-249` `getHomepage()`
- **Queries (8 sequential):**
  1. Banners (order by sortOrder)
  2. Featured photographers (join photographers, cities, states)
  3. Photographer options (approved only)
  4. Homepage sections
  5. Services (all)
  6. States with images (active only)
  7. Cities with images (active only, join states)
  8. Locations assembly in JS
- **Issues:** All 8 await sequentially; no `Promise.all`.

### 10. Blog (`/admin/blog`)
**File:** `src/app/admin/blog/page.tsx` → `src/lib/admin-data.ts:252-256` `getBlogList()`
- **Query (1 simple):** Select published fields, order by updatedAt desc.
- **Good:** Simple, single query.

### 11. Landing Pages (`/admin/landing-pages`)
**File:** `src/app/admin/landing-pages/page.tsx` → `src/lib/admin-data.ts:260-264` `getLandingList()`
- **Query (1 simple):** Select fields, order by updatedAt desc.
- **Good:** Simple, single query.

### 12. Landing Page Options (`/admin/landing-pages/new` or edit)
**File:** `src/lib/admin-data.ts:268-279` `getLandingOptions()`
- **Queries (5 parallel via `Promise.all` ✓):**
  1. Services
  2. States
  3. Cities
  4. Brands
  5. Models
- **Good:** Uses `Promise.all`.

---

## D. Login and Authentication Performance

### Customer Authentication (`/login`, `/register`, `/verify`, etc.)
**Flow:** `AuthForm` (client) → `/api/auth/*` (server) → Supabase Auth → redirect

| Stage | Operation | Latency Source |
|-------|-----------|----------------|
| Page load | `AuthForm` client component | JS bundle download + hydration |
| Form submit | `fetch('/api/auth/login')` | Network RTT |
| Rate limit | `sharedRateLimit()` → `app_private.rate_limits` upsert | DB round trip + transaction |
| Auth | `supabase.auth.signInWithPassword()` | Supabase Auth API call (~100–300ms) |
| Role check | `roleOf(user)` → `user.app_metadata.role` | In-memory (fast) |
| Profile ensure | `ensurePhotographerProfile()` (photographer only) | DB query if profile missing |
| Redirect | `router.replace()` | Client navigation |

**Issues:**
1. **Middleware duplicate auth** — `src/proxy.ts:68` calls `getUser()` on every protected request, then route handler calls it again.
2. **Rate limit DB write** — `sharedRateLimit` upserts on every attempt (even failed), adding DB latency.
3. **No connection pooling** — `max: 1` serializes rate limit + auth queries.
4. **OTP email dependency** — Registration/verify depends on SMTP delivery (uncontrollable latency).

### Photographer Authentication (`/photographer/login`, etc.)
Same flow as customer, but:
- Role = `photographer`
- `ensurePhotographerProfile()` creates photographer row if missing (extra DB write on first login).
- Redirect to `/photographer/profile` after verify.

### Admin Authentication (`/login`)
Same flow, role = `admin`.
- No profile creation.
- Redirect to `/admin/dashboard`.

### Middleware Overhead (`src/proxy.ts`)
- **Every protected request** (admin, photographer, reviewer, services, photographers, blog, landing pages):
  1. `publicRouteExists()` → `withAnon()` → DB query for slug validation
  2. `createServerClient()` → `supabase.auth.getUser()` → Supabase Auth API call
- **Public routes** still hit `publicRouteExists()` for dynamic segments.

---

## E. Database Performance

### Schema & Indexes Analysis

| Table | Row Estimate | Current Indexes | Missing Indexes |
|-------|--------------|-----------------|-----------------|
| `photographers` | ~1K–10K | `user_id` (unique), `slug` (unique), `status`, `state_id`, `city_id` | Composite: `(status, state_id)`, `(status, city_id)`, `(status, created_at)` |
| `packages` | ~5K–50K | `photographer_id`, `service_id`, `status`, `level`, `offer_price`, unique `(photographer_id, service_id, level)` | Composite: `(status, offer_price)`, `(photographer_id, status)`, `(service_id, status)` |
| `photographer_services` | ~5K–20K | `photographer_id`, `service_id`, unique `(photographer_id, service_id)` | — |
| `portfolio_images` | ~10K–100K | `segment_id`, `status`, `(segment_id, sort_order)` | Composite: `(status, segment_id)` |
| `service_reviews` | ~1K–10K | `reviewer_user_id`, `photographer_id`, `service_id`, `status`, `(photographer_id, service_id)` | Composite: `(photographer_id, status)`, `(service_id, status)` |
| `cities` | ~500–5K | `state_id`, `is_active`, unique `(state_id, slug)` | Composite: `(is_active, state_id)` |
| `states` | ~30–50 | `is_active`, unique `slug` | — |
| `services` | ~10–30 | `slug` (unique), `status` | — |
| `smartphone_models` | ~100–500 | `brand_id`, `status`, unique `(brand_id, slug)` | Composite: `(status, brand_id)` |
| `homepage_banners` | ~5–20 | `is_active`, `sort_order` | — |
| `landing_pages` | ~10–100 | `slug` (unique) | Composite: `(status, service_id)`, `(status, state_id)` |

### Query Patterns & Issues

1. **Correlated Subqueries** — Multiple functions use `(select count(*) from ... where ... = outer.id)`:
   - `getMasterData()`: `uses` count per service/brand/model
   - `getLocations()`: `uses` count per city
   - `getPackages()`: `images` count per package
   - `getHomepage()`: not directly, but featured query joins

2. **N+1 in Application Layer** — `getPhotographers()` fetches all photographers, then separate query for all phones, then JS `.filter()` per photographer.

3. **Sequential `await`** — Almost every data fetching function uses sequential `await` instead of `Promise.all`.

4. **RLS Policy Cost** — Every query runs through `is_admin()` / `is_photographer_owner()` which query `auth.users`. These are `SECURITY DEFINER` functions executing per row per policy.

5. **Connection Pool** — `max: 1` in `src/db/index.ts:12` means:
   - Only 1 query at a time across entire application
   - All `await` points become serialization points
   - Under load, requests queue

6. **Supabase Pooler** — Not configured; direct connection to Supabase with single connection.

### Triggers & Functions Overhead
- `update_updated_at_column()` — fires on every UPDATE (14 tables)
- `validate_package_image_count()` — fires on package_images INSERT/DELETE (counts rows)
- `cascade_photographer_deletion()` — disables/enables trigger, multiple DELETEs
- `validate_package_publish_images()` — counts images on status change to published
- `sync_package_prices()` — fires on packages INSERT/UPDATE (syncs price/offer_price/base_price)
- `guard_package_owner_changes()` — complex logic on packages UPDATE
- `photographer_content_locked()` — checks admin/photographer status

---

## F. Frontend and Backend Performance

### Frontend

#### JavaScript Bundle
| Dependency | Size (est.) | Used In | Optimization |
|------------|-------------|---------|--------------|
| `@tiptap/*` | ~500KB | Admin CMS (blog, landing pages) | **Dynamic import only on admin CMS pages** |
| `marked` | ~100KB | Blog/landing page rendering | Replace with lighter markdown |
| `@aws-sdk/client-s3` | ~2MB | Image upload (admin, photographer) | Tree-shake; use v3 modular imports |
| `sharp` | ~10MB (native) | Build-time only (image optimization) | Not in client bundle |
| `drizzle-orm` | ~200KB | Server components only | Not in client bundle |
| `@supabase/ssr` | ~50KB | Auth | Required |

#### Hydration & Rendering
- **Server Components by default** — Good; most pages are RSC.
- **Client Components** — `AuthForm`, `ImageUpload`, `FiltersBar`, `PackageCard`, `PhotographerCard`, `Modal`, `Tabs`, `AdminForm`, `PanelForm`, `Photo` (partial).
- **No `dynamic` imports** for heavy client components (Tiptap, Modals).
- **`experimental.inlineCss: true`** — Inlines Tailwind (~10KB) into HTML; no render-blocking CSS but not cached across pages.
- **`partialPrefetching: true`** — Experimental; may help navigation.

#### Image Loading
- **`Photo` component** — Uses `next/image` but `unoptimized={!optimize}`. Only `wide=true` (hero/banner) images are optimized.
- **Card images** (PackageCard, PhotographerCard) — Served at original R2 size (up to 2400px), no `srcset`, no `sizes` optimization.
- **Admin portfolio images** — Uses raw `<img>` tag (eslint disabled), no optimization.
- **Photographer uploads** — `ImageUpload` component uploads to R2 via presigned URLs; no client-side resize before upload.

#### Font Loading
- No custom font configuration visible; likely using system fonts (good).

#### Layout Shifts
- `Photo` component uses `fill` + `aspect-[16/9]` containers — reserves space.
- `PackageCard` / `PhotographerCard` have fixed aspect ratios — good.
- Hero banner loads with `priority` — good for LCP.

### Backend

#### Server Actions
- All admin actions wrapped in `run()` / `runAndPurge()` → `asAdmin()` → `withUser()` → transaction.
- Each action: verify admin → DB transaction → `revalidatePath("/", "layout")` + `updateTag(PUBLIC_TAG)`.
- **Issue:** `revalidatePath("/", "layout")` invalidates entire site layout cache on every admin write.

#### Route Handlers (API)
- Auth endpoints: `login`, `register`, `verify`, `forgot-password`, `reset-password`, `logout`.
- Upload endpoints: `/api/admin/uploads`, `/api/photographer/uploads` — presigned URL generation.
- **Rate limiting** on auth endpoints hits DB (`sharedRateLimit`).

#### Middleware / Proxy
- `src/proxy.ts` runs on all dynamic routes + protected prefixes.
- **Auth check** on every protected request → Supabase Auth `getUser()`.
- **Slug validation** on every dynamic route → DB query via `withAnon()`.

#### Data Access Patterns
- **Admin:** `asAdmin()` → `withUser()` → transaction as authenticated user (RLS applies).
- **Public:** `withAnon()` → transaction as `anon` role (RLS applies).
- **Photographer:** `asPhotographer()` → `withUser()` → transaction as authenticated user.
- **All use transactions** — even for reads (`accessMode: "read only"` for anon).

---

## G. Production Performance

### Vercel Deployment Configuration
- **Output:** `standalone` (Docker-ready)
- **Cache Life:** `public` profile — `stale: 300s`, `revalidate: 3600s`, `expire: 86400s`
- **Cache Tag:** `public` — invalidated on admin writes via `updateTag(PUBLIC_TAG)`
- **Image Optimization:** Only R2 URLs in `remotePatterns`; `inlineCss: true`
- **Partial Prefetching:** Enabled (experimental)

### Expected Core Web Vitals (Laboratory / Lighthouse)

| Metric | Expected | Notes |
|--------|----------|-------|
| **TTFB** | 800–2000ms | Sequential DB queries + connection pool + Supabase Auth in middleware |
| **FCP** | 1.5–3s | Inlined CSS helps; but JS bundle large; server components stream |
| **LCP** | 2.5–4s | Hero image optimized (priority); but card images unoptimized |
| **CLS** | <0.1 | Aspect ratio containers reserve space; good |
| **INP** | 200–500ms | Client components (AuthForm, FiltersBar) hydrate; Tiptap heavy |
| **TBT** | 300–800ms | Main thread blocked by hydration + large bundle |
| **JS Transfer** | 400–600KB gzipped | Tiptap + marked + AWS SDK chunks if not split |
| **Image Transfer** | High | Unoptimized R2 images at full resolution |

### Real Production Measurements Needed
- **Vercel Analytics / Speed Insights** — Not configured in codebase.
- **Lighthouse CI** — Not configured.
- **Real User Monitoring (RUM)** — Not implemented.
- **Database Query Latency** — Supabase dashboard shows query duration; not captured in code.
- **Supabase Auth Latency** — Not measured.

### Local vs Production Differences
| Aspect | Local (`next dev`) | Production (`next start` / Vercel) |
|--------|-------------------|-----------------------------------|
| Cache | No persistent cache | `cacheLife` + `cacheTag` active |
| Connection Pool | `max: 1` (same) | Same unless Supabase pooler used |
| Image Optimization | Local Next.js Image API | Vercel Image Optimization (if configured) |
| CSS | Inlined per request | Inlined per request |
| Middleware | Runs on every request | Runs on Edge (Vercel) — lower latency to Supabase? |
| Rate Limit | In-memory (single instance) | Shared via DB (multi-instance) |

---

## H. Prioritized Optimization Plan

### Critical — Significantly Affects Usability / Blocks Workflows

| # | Fix | Files | Expected Improvement |
|---|-----|-------|----------------------|
| C1 | **Increase DB connection pool** from `max: 1` to `max: 20` (or use Supabase pooler) | `src/db/index.ts:12` | **10–50× throughput**; eliminates query serialization |
| C2 | **Parallelize sequential queries** with `Promise.all` in all data fetching functions | `src/lib/admin-data.ts` (getDashboard, getHomepage, getPhotographers, getLocations, getMasterData), `src/lib/photographer.ts` (getDashboardData, getProfileData, getServicesData, getPortfolioData), `src/lib/public.ts` (getServiceShowcase, getHomepage components) | **2–8× latency reduction** per page (removes sequential wait) |
| C3 | **Fix middleware duplicate auth** — cache `getUser()` result in request headers | `src/proxy.ts`, `src/app/api/auth/*/route.ts` | **Eliminates 1 Supabase Auth round trip** per protected request |
| C4 | **Move rate limiting off DB** to in-memory (with sticky sessions) or Upstash Redis | `src/lib/rate-limit.ts` | **Removes DB write** on every auth attempt; reduces auth latency by 50–100ms |

### High — Noticeable Performance Improvement

| # | Fix | Files | Expected Improvement |
|---|-----|-------|----------------------|
| H1 | **Add composite database indexes** for common filter combinations | Supabase migration (new) | **10–100× faster** filtered queries; avoids seq scans |
| H2 | **Replace correlated subqueries** with `LEFT JOIN ... GROUP BY` or denormalized columns | `src/lib/admin-data.ts` (getMasterData, getLocations, getPackages), `src/lib/public.ts` (getServiceShowcase) | **Reduces query complexity** from O(N) subqueries to single scan |
| H3 | **Optimize all images** — enable Next.js Image optimization for R2 URLs; add `sizes` prop | `next.config.ts:9`, `src/components/Photo.tsx`, `src/components/PackageCard.tsx`, `src/components/PhotographerCard.tsx` | **50–80% image byte reduction**; faster LCP/CLS |
| H4 | **Dynamic import heavy client components** (Tiptap, Modals, ImageUpload) | Admin CMS pages, photographer panel | **Reduces initial JS bundle** by 200–400KB; faster hydration |
| H5 | **Cache slug validation** in middleware (Edge KV or in-memory with TTL) | `src/proxy.ts:23-38` | **Eliminates DB query** on every dynamic route access |
| H6 | **Replace `marked` with lighter markdown renderer** | `package.json`, CMS preview/render | **~50KB bundle reduction** |
| H7 | **Tree-shake AWS SDK v3** — import only `@aws-sdk/client-s3` commands used | `package.json`, upload APIs | **~1MB bundle reduction** (if modular imports used) |

### Medium — Worthwhile Improvement

| # | Fix | Files | Expected Improvement |
|---|-----|-------|----------------------|
| M1 | **Denormalize `image_count` on packages** — maintain via trigger | `packages` table, trigger on `package_images` | **Eliminates correlated subquery** in `getPackages` |
| M2 | **Batch phone fetch in `getPhotographers`** using lateral join or single query | `src/lib/admin-data.ts:56-84` | **Removes 2nd query + JS filter** |
| M3 | **Use `DISTINCT ON` / window functions** in `getServiceShowcase` for photographer deduplication | `src/lib/public.ts:188-209` | **Pushes filtering to DB**; reduces data transfer |
| M4 | **Avoid `revalidatePath("/", "layout")` on every admin write** — target specific paths | `src/app/admin/actions.ts:32` | **Reduces cache invalidation scope**; faster subsequent reads |
| M5 | **Add pagination to admin portfolio/packages** beyond fixed limits | `src/app/admin/portfolio/page.tsx`, `src/app/admin/packages/page.tsx` | **Prevents large result sets** slowing UI |
| M6 | **Optimize RLS policies** — use `auth.jwt() ->> 'role'` instead of `auth.users` lookup | Supabase migrations | **Reduces per-row policy cost** |

### Low — Optional Optimization

| # | Fix | Files | Expected Improvement |
|---|-----|-------|----------------------|
| L1 | **Enable `cacheLife` profiles for admin data** (short TTL) | `next.config.ts`, admin data functions | **Caches admin reads** briefly; reduces DB load |
| L2 | **Client-side image resize before upload** | `src/components/ImageUpload.tsx` | **Reduces upload time + R2 storage** |
| L3 | **Prefetch photographer/profile data** on hover | `src/components/PhotographerCard.tsx` | **Perceived faster navigation** |
| L4 | **Service Worker for offline cache** | New file | **Return visit performance** |
| L5 | **Database query logging/monitoring** | Supabase dashboard / pg_stat_statements | **Observability** |

---

## I. Baseline Performance Scorecard

| Metric | Current (Estimated) | Target (Post-Critical) | Measurement Method |
|--------|---------------------|------------------------|-------------------|
| **Admin Dashboard TTFB** | 1500–3000ms | <500ms | Local `curl -w` / Vercel Logs |
| **Admin Photographers TTFB** | 2000–4000ms | <800ms | Local / Vercel |
| **Login Page Load (FCP)** | 1500–2500ms | <1000ms | Lighthouse |
| **Login Submit Latency** | 800–1500ms | <400ms | Browser DevTools Network |
| **Public Homepage TTFB** | 800–1500ms | <400ms | Vercel Logs |
| **Public Homepage LCP** | 3000–5000ms | <2500ms | Lighthouse / Web Vitals |
| **Search Results TTFB** | 1000–2000ms | <500ms | Local / Vercel |
| **Photographer Dashboard TTFB** | 1500–3000ms | <600ms | Local / Vercel |
| **DB Connection Pool Utilization** | 100% (max 1) | <50% (max 20) | Supabase Dashboard |
| **Avg Query Latency (p95)** | 200–500ms | <50ms | Supabase `pg_stat_statements` |
| **JS Bundle Size (gzipped)** | ~450KB | <200KB | `next build` output |
| **Image Transfer (homepage)** | ~2–5MB | <500KB | Lighthouse / DevTools |
| **CLS** | <0.1 | <0.1 | Lighthouse |
| **INP** | 300–600ms | <200ms | Lighthouse / RUM |

### How to Measure (Next Steps)
1. **Enable Vercel Speed Insights** — Add `@vercel/speed-insights` to layout.
2. **Run Lighthouse CI** — Local and production URLs.
3. **Supabase Query Performance** — `pg_stat_statements` in Supabase dashboard.
4. **Local Load Test** — `wrk` or `k6` against `next start` with production build.
5. **Trace Key Flows** — Use `console.time` / `performance.mark` in server components and middleware.

---

## Appendix: Key Files Reference

| Area | File |
|------|------|
| DB Connection | `src/db/index.ts` |
| DB Transactions | `src/db/with-anon.ts`, `src/db/with-user.ts` |
| Admin Data Fetching | `src/lib/admin-data.ts` |
| Photographer Data | `src/lib/photographer.ts` |
| Public Data Fetching | `src/lib/public.ts` |
| Auth Logic | `src/lib/auth.ts`, `src/proxy.ts` |
| Rate Limiting | `src/lib/rate-limit.ts` |
| Admin Actions | `src/app/admin/actions.ts` |
| Auth API Routes | `src/app/api/auth/*/route.ts` |
| Middleware | `src/proxy.ts` |
| Homepage | `src/app/(site)/page.tsx` |
| Search | `src/app/(site)/search/page.tsx`, `src/components/Listing.tsx` |
| Photographer Panel | `src/app/photographer/(panel)/*/page.tsx` |
| Admin Pages | `src/app/admin/*/page.tsx` |
| Image Component | `src/components/Photo.tsx` |
| Package/Photographer Cards | `src/components/PackageCard.tsx`, `src/components/PhotographerCard.tsx` |
| Next Config | `next.config.ts` |
| Package.json | `package.json` |
| Supabase Migrations | `supabase/migrations/*.sql` |
| Database Schema | `src/db/schema/*.ts` |

---

**End of Audit Report**  
This report provides a precise understanding of why PhonePhotography.in is slow. The critical fixes (connection pool, query parallelization, middleware auth, rate limiting) should be implemented first before any feature work. All measurements are estimates based on code analysis; production telemetry should be added to validate.