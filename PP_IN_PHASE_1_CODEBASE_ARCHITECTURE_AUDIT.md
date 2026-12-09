# PP.IN – Phase 1: Full Codebase and Architecture Audit

## Project
PhonePhotography.in (PP.In)

## 1. Executive Summary

This audit examined the PhonePhotography.in (PP.In) codebase — a marketplace connecting customers with smartphone photographers across India. The application is built with **Next.js 16.4.6 (App Router)**, **React 19.3.0**, **TypeScript**, **Tailwind CSS 4.3.3**, **PostgreSQL 16** (via Drizzle ORM), **Supabase Auth**, and **Cloudflare R2** for image storage.

The architecture follows a **three-portal model**:
- **Public website** — homepage, services, photographer listings, search, profiles, portfolios, reviews
- **Customer portal** ("reviewer") — registration, login, review submission
- **Photographer portal** — 5-step onboarding, dashboard, profile/services/packages/portfolio management, account settings
- **Admin panel** — dashboard, photographer management, review moderation, package/portfolio moderation, master data, homepage/CMS management

**Key strengths**: Strong security posture with RLS + database triggers, well-structured caching with Next.js cache tags, comprehensive image processing pipeline, rate limiting at multiple levels, clear separation of concerns via server actions, and idempotent dev seeding.

**Primary concerns**: In-memory rate limiting doesn't scale across instances, some duplicated query logic between admin/photographer data layers, the `photographer_devices` table exists in migration but renamed to `photographer_phones` in code, no background job infrastructure, limited test coverage.

---

## 2. Confirmed Technology Stack

| Component | Technology | Version | Evidence |
|-----------|------------|---------|----------|
| **Frontend Framework** | Next.js (App Router) | 16.4.6 | `package.json:25`, `next.config.ts` |
| **UI Library** | React | 19.3.0 | `package.json:27-28` |
| **Language** | TypeScript | 5.x | `tsconfig.json`, `package.json:40` |
| **Styling** | Tailwind CSS | 4.3.3 | `package.json:32,39`, `next.config.ts:41-45` |
| **Database** | PostgreSQL | 16 | `docker-compose.yml:5`, `supabase/config.toml:39` |
| **ORM** | Drizzle ORM | 0.45.4 | `package.json:23`, `src/db/index.ts`, `drizzle.config.ts` |
| **Auth** | Supabase Auth (SSR) | 2.119.2 / 0.12.7 | `package.json:14-15`, `src/lib/supabase/server.ts`, `src/lib/auth.ts` |
| **Image Storage** | Cloudflare R2 (S3 API) | — | `package.json:13`, `src/lib/r2.ts`, `next.config.ts:12` |
| **Image Processing** | Sharp | 0.35.5 | `package.json:29`, `src/lib/image.ts` |
| **Rich Text Editor** | Tiptap | 3.35.1 | `package.json:16-21`, `src/components/RichTextEditor.tsx` |
| **Build Tool** | Turbopack (Next.js) | — | `next.config.ts:39-46`, `package.json:32` |
| **Package Manager** | npm | — | `package-lock.json`, `package.json` scripts |
| **Deployment** | Docker (standalone output) | — | `Dockerfile`, `docker-compose.yml`, `next.config.ts:5` |
| **Local DB** | Supabase Local (PostgreSQL 16) | — | `supabase/config.toml`, `docker-compose.yml` |
| **Testing** | None configured (test scripts exist but no test runner) | — | `scripts/test-*.mjs`, no vitest/jest in package.json |
| **Monitoring/Logging** | Console only | — | No APM/logging packages in deps |
| **Email/OTP** | Supabase Auth (local SMTP) | — | `supabase/config.toml:117-122`, `src/lib/auth-email.ts` |

**UNKNOWN**: CDN configuration (beyond R2 public URL), production hosting platform, error monitoring service.

---

## 3. Repository Structure

```
PhonePhotography/
├── .github/                    # GitHub workflows (not inspected)
├── .next/                      # Build output (gitignored)
├── node_modules/               # Dependencies
├── public/                     # Static assets
│   ├── seed/                   # Generated demo placeholders
│   └── auth/                   # Auth page images
├── scripts/                    # Utility scripts (seed, cleanup, export)
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── (site)/             # Public website route group
│   │   │   ├── page.tsx        # Homepage
│   │   │   ├── photographers/  # Listing + profile pages
│   │   │   ├── services/       # Service hub + service pages
│   │   │   ├── search/         # Internal search
│   │   │   ├── [slug]/         # CMS landing pages
│   │   │   ├── blog/           # Blog posts
│   │   │   └── ... static pages
│   │   ├── admin/              # Admin panel
│   │   │   ├── dashboard/
│   │   │   ├── photographers/
│   │   │   ├── master-data/
│   │   │   ├── locations/
│   │   │   ├── packages/
│   │   │   ├── portfolio/
│   │   │   ├── homepage/
│   │   │   ├── blog/
│   │   │   └── landing-pages/
│   │   ├── photographer/       # Photographer portal
│   │   │   ├── (panel)/        # Protected panel pages
│   │   │   │   ├── dashboard/
│   │   │   │   ├── profile/
│   │   │   │   ├── services/
│   │   │   │   ├── portfolio/
│   │   │   │   └── settings/
│   │   │   ├── setup/          # 5-step onboarding
│   │   │   ├── login/register/verify/forgot-password/reset-password/
│   │   ├── api/                # Route handlers
│   │   │   ├── auth/           # Auth endpoints (login, register, verify, google, etc.)
│   │   │   ├── admin/uploads/
│   │   │   └── photographer/uploads/
│   │   ├── auth/callback/      # OAuth callback
│   │   ├── login/              # Customer login page
│   │   └── reviewer/           # (Empty - customer portal uses /reviewer prefix via proxy)
│   ├── components/             # React components
│   │   ├── AuthForm.tsx, AuthLayout.tsx
│   │   ├── RoleGuard.tsx, PanelShell.tsx
│   │   ├── Public components: PackageCard, PhotographerCard, FiltersBar, etc.
│   │   ├── Panel components: AdminForm, PanelForm, PanelUI, ImageUpload, etc.
│   │   └── Feature components: Reviews, ReviewForm, RichTextEditor, etc.
│   ├── db/                     # Database layer
│   │   ├── index.ts            # Drizzle client + connection pool
│   │   ├── with-anon.ts        # Read-only transaction as 'anon' role
│   │   ├── with-user.ts        # Transaction as authenticated user
│   │   └── schema/             # 20 table definitions
│   ├── lib/                    # Server-side utilities
│   │   ├── auth.ts             # Role detection, getUser (cached)
│   │   ├── auth-email.ts       # OTP timing, portal validation
│   │   ├── public.ts           # All public read queries (cached)
│   │   ├── admin-data.ts       # Admin read queries
│   │   ├── photographer.ts     # Photographer panel queries
│   │   ├── admin.ts            # Admin authorization + transaction wrapper
│   │   ├── photographer-profile.ts # Profile creation, role claiming
│   │   ├── r2.ts               # R2 storage operations
│   │   ├── image.ts            # Sharp image processing
│   │   ├── rate-limit.ts       # In-memory + shared (PG) rate limiting
│   │   ├── validate.ts         # Input validation helpers
│   │   ├── format.ts           # Client-safe formatting
│   │   ├── resolve.ts          # Slug resolution
│   │   ├── cms.ts              # Blog/landing page queries
│   │   ├── rich-text.ts        # Tiptap sanitization + markdown
│   │   ├── seo.ts              # Metadata generation
│   │   ├── site.ts             # Site constants
│   │   ├── cache-tags.ts       # Cache tag constants
│   │   ├── jsonld.ts           # Structured data
│   │   ├── sitemap-data.ts     # Static param generation
│   │   ├── home-sections.ts    # Homepage section keys
│   │   └── supabase/server.ts  # SSR Supabase client
│   ├── hooks/                  # Empty (placeholder)
│   ├── services/               # Empty (placeholder)
│   ├── types/                  # Empty (placeholder)
│   ├── styles/globals.css      # Global styles
│   └── proxy.ts                # Middleware for auth + slug validation
├── supabase/
│   ├── config.toml             # Local Supabase config
│   └── migrations/             # 19 SQL migrations
├── package.json, tsconfig.json, next.config.ts
├── docker-compose.yml, Dockerfile
└── README.md
```

**Architectural Observations**:
- Clean separation: `(site)` public group, `admin`, `photographer`, `api` at root level
- Server actions co-located: `actions.ts` in each feature directory
- Database access isolated in `src/db/` with three transaction modes
- Middleware (`proxy.ts`) handles auth enforcement + dynamic route validation before render
- No `services/` or `hooks/` implementation yet (placeholders only)

---

## 4. Complete Application Architecture

### 4.1 Request Flow

```
Request → proxy.ts (middleware)
  ├─ Auth enforcement: /admin, /photographer, /reviewer → role check via Supabase getClaims()
  ├─ Dynamic route validation: /services/[slug], /photographers/..., /blog/[slug], /[slug]
  │   → withAnon DB lookup → 404 if not found (real HTTP 404 for crawlers)
  └─ Pass through to page/layout
       ├─ Server Components: Direct DB via withAnon (public) / withUser (authed)
       ├─ Server Actions: POST → asAdmin/asPhotographer/withUser → DB mutation → revalidatePath + updateTag
       └─ Client Components: fetch to /api/* or form actions
```

### 4.2 Database Access Layers

| Layer | Role | RLS Context | Use Case |
|-------|------|-------------|----------|
| `withAnon` | `anon` | Public policies only | All public reads (homepage, listings, profiles) |
| `withUser(userId)` | `authenticated` | User's JWT claims + `auth.uid()` | Photographer panel, customer reviews |
| `asAdmin` → `withUser(adminId)` | `authenticated` + `is_admin()` | Admin policies | Admin panel reads/writes |
| `asPhotographer` → `withUser(photographerUserId)` | `authenticated` | Photographer policies + triggers | Photographer panel writes |

### 4.3 Caching Strategy

- **Public reads**: `"use cache"` + `cacheLife("public")` + `cacheTag("public")` → 5 min stale, 1 hr revalidate, 24 hr expire
- **Invalidation**: Admin/photographer writes call `updateTag("public")` + `revalidatePath("/", "layout")`
- **Uncached**: Free-text search (`q` param) runs `dynamic()` bypassing cache
- **Build-time**: `generateStaticParams` for known slugs; `instant = false` allows on-demand rendering

---

## 5. Public Website Architecture

### 5.1 Pages & Components

| Route | Page Component | Key Data Functions | Caching |
|-------|----------------|-------------------|---------|
| `/` | `src/app/(site)/page.tsx` | `getBanner`, `getFilterOptions`, `getServiceShowcase`, `getFeaturedPhotographers`, `getStatesWithCounts`, `getLinkableServices`, `getHiddenSections` | All cached (`"use cache"`) |
| `/photographers` | `src/app/(site)/photographers/page.tsx` | `countPhotographers`, `listPhotographers` (via `PhotographerResults`) | Cached |
| `/photographers/[state]` | `PhotographerListingPage` | `resolveListing`, `getCoverage`, `countPhotographers`, `listPhotographers` | Cached + static params |
| `/photographers/[state]/[segment]` | `PhotographerListingPage` | Same as above (city or service) | Cached + static params |
| `/photographers/[state]/[city]/[service]` | `PhotographerListingPage` | Same as above | Cached + static params |
| `/photographers/p/[slug]` | Profile page | `getProfile`, `getProfileService` (per `?service=`) | Cached + static params (prerendered profiles) |
| `/services` | `src/app/(site)/services/page.tsx` | `getLinkableServices`, `getCoverage` | Cached |
| `/services/[service]` | Service page | `resolveService`, `searchPackages` (via `PackageResults`), `getCoverage` | Cached + static params |
| `/search` | Search page | `searchPackages` (uncached when `q` present) | Uncached for free text |
| `/[slug]` | CMS landing page | `getLandingPage`, `countLandingResults`, `searchPackages` | Cached + static params |
| `/blog` | Blog index | `getBlogPosts` | Cached |
| `/blog/[slug]` | Blog post | `getBlogPost` | Cached |

### 5.2 Key Public Data Functions (`src/lib/public.ts`)

- **`searchPackages`** — Core search with filters (service, location, phone, price range, level, free text). Uses LATERAL joins for first image + first phone model per package. Cached unless free text.
- **`getServiceShowcase`** — Homepage mix: 1 Basic, 2 Standard, 1 Premium from different photographers.
- **`listPhotographers`** — Photographer cards with batched service names (no N+1).
- **`getCoverage`** — Aggregated facts for SEO/intro text: services, cities, photographer counts, min price.
- **`getProfile` / `getProfileService`** — Photographer profile + service page data (packages, portfolio, videos, reviews).
- **`resolveListing` / `resolveService` / `findLocation`** — Slug validation (used by proxy + pages).

### 5.3 Components

- `PackageCard`, `PhotographerCard`, `PhotographerListingPage`, `ServiceSectionList`
- `FiltersBar` (URL-synced), `LocationStrip`, `PageHero`, `TierCards`, `PortfolioGrid`
- `Reviews` + `ReviewForm` (client-side, calls server action)
- `RichText` rendering (from Tiptap JSON)

---

## 6. Customer Authentication Architecture

### 6.1 Portals & Roles

| Portal | Path Prefix | Role | Auth Cookie |
|--------|-------------|------|-------------|
| Customer ("reviewer") | `/reviewer/*` | `customer` | Supabase SSR |
| Photographer | `/photographer/*` | `photographer` | Supabase SSR |
| Admin | `/admin/*` | `admin` | Supabase SSR |

### 6.2 Auth Flow

1. **Registration** (`/api/auth/register`) → Supabase `signUp` with `signup_role` in `user_metadata` → DB trigger `assign_default_role` sets `app_metadata.role` → Email OTP sent
2. **Login** (`/api/auth/login`) → `signInWithPassword` → Verify `roleOf(user) === portal` → Set session cookie
3. **Google OAuth** (`/api/auth/google`) → PKCE flow → `/auth/callback` → Role enforcement:
   - New Google accounts from photographer portal → `claimPhotographerRole` (updates `app_metadata.role`)
   - Cross-portal login blocked with clear message
4. **Email Verification** (`/api/auth/verify`) → `verifyOtp` → Redirect to setup (photographer) or home (customer)
5. **Password Reset** (`/api/auth/forgot-password` → `/api/auth/reset-password`) → Supabase `resetPasswordForEmail`

### 6.3 Middleware Enforcement (`proxy.ts`)

- `AREAS` config maps prefix → required role + login URL
- `PUBLIC` regex exempts `/photographer/login`, `/reviewer/register`, etc.
- `getClaims()` refreshes expired sessions, verifies JWT locally
- Role mismatch → redirect to correct portal's home

### 6.4 Rate Limiting

- **Shared (PostgreSQL)**: `/api/auth/*` endpoints — per-IP + per-email buckets, atomic upsert
- **In-memory**: Authenticated actions (uploads, reviews) — per-user, fixed window

---

## 7. Photographer Panel Architecture

### 7.1 Onboarding (5 Steps) — `/photographer/setup`

| Step | Fields | Action |
|------|--------|--------|
| 1 | Business name, phone, WhatsApp, state, city | `saveSetupBasics` |
| 2 | Profile photo, banner, logo (optional) | Image upload API |
| 3 | About text, smartphone models (1-2) | `saveSetupAbout` |
| 4 | Instagram (required), YouTube, website | `saveSetupSocial` |
| 5 | First package (service + level + details) | `savePackage` + `finishSetup` |

- Steps can be revisited; validation via `collect()` saves valid fields even when one fails
- Completion tracked via `completion()` function (8 criteria)
- `onboardingCompleted` flag gates panel access

### 7.2 Panel Pages (`/photographer/(panel)/*`)

| Page | Data Function | Key Actions |
|------|--------------|-------------|
| Dashboard | `getDashboardData` | Stats, completion %, package status counts |
| Profile | `getProfileData` | `saveProfile` (partial saves), `removeProfileImage` |
| Services & Packages | `getServicesData` | `addService`, `removeService`, `savePackage`, `movePackage` (submit/withdraw), `deletePackage`, image upload |
| Portfolio | `getPortfolioData` | `savePortfolioVideos`, `deletePortfolioImage` |
| Account Settings | — | `updateAccountEmail`, `changePassword` |

### 7.3 Authorization

- `RoleGuard` → `requireRole("photographer")` → `asPhotographer` → `withUser(photographerUserId)`
- DB triggers (`guard_package_owner_changes`, `guard_portfolio_image_owner_changes`) enforce:
  - Rejected/inactive photographers cannot modify content
  - Package status transitions limited (draft ↔ pending_review only)
  - Published package edits → back to `pending_review`
  - Portfolio images start as `pending_review`; only admin can approve

### 7.4 Image Uploads

- `POST /api/photographer/uploads` → `kind=package|portfolio|profile_photo|logo|banner`
- Sharp processing: validate format, strip EXIF, resize ≤2400px, WebP q82
- R2 key: `kind/photographerId/parentId/uuid.webp`
- DB insert + R2 upload in same transaction (rollback on failure)
- Limits: 1 banner/package, 50 portfolio images/photographer, 2 smartphone models

---

## 8. Admin Panel Architecture

### 8.1 Pages & Functions

| Page | Data Source | Key Actions |
|------|-------------|-------------|
| Dashboard | `getDashboard` | Stats + recent signups |
| Photographers | `getPhotographers`, `getPhotographerDetail`, `getReviews` | `setPhotographerStatus`, `updatePhotographer`, `setReviewStatus` |
| Master Data | `getMasterData` | `saveMaster`, `setMasterStatus`, `deleteMaster` (services, brands, models) |
| Locations | `getLocations` | `saveState`, `saveCity`, `setLocationActive`, `deleteLocation`, `saveLocationLogo`, `saveBranding` |
| Packages | `getPackages` | `setPackageStatus` (moderation transitions), `setImageStatus` |
| Portfolio | `getPortfolioImages` | `setImageStatus` |
| Homepage | `getHomepage` | `saveBanner`, `deleteBanner`, `setSectionActive`, `saveLocationLogo`, `saveBranding`, `setServiceOnHome`, featured management |
| Blog | `getBlogList`, `getBlogForEdit` | `saveBlogPost`, `setBlogStatus`, `deleteBlogPost` |
| Landing Pages | `getLandingList`, `getLandingForEdit`, `getLandingOptions` | `saveLandingPage`, `setLandingStatus`, `deleteLandingPage` |

### 8.2 Authorization

- `RoleGuard` → `requireRole("admin")` → `asAdmin` → `withUser(adminId)`
- `is_admin()` SQL function checks `auth.users.raw_app_meta_data->>'role' = 'admin'`
- All admin writes call `revalidatePath("/", "layout")` + `updateTag("public")`

### 8.3 Admin Uploads

- `POST /api/admin/uploads` → `kind=banners` (homepage banners, state/city logos)
- CSRF check via `Origin` header
- Rate limited: 60/min per admin
- Same Sharp + R2 pipeline as photographer uploads

---

## 9. Database Access Architecture Overview

### 9.1 Schema (20 Tables)

| Table | Purpose | Key Indexes |
|-------|---------|-------------|
| `photographers` | Core profile + status | `user_id` unique, `slug` unique, `status`, `state_id`, `city_id` |
| `packages` | Service packages (basic/standard/premium) | `(photographer_id, service_id, level)` unique, `status`, `offer_price` |
| `package_images` | Banner images per package | `package_id`, `sort_order` |
| `portfolio_segments` | One per service (slug = service slug) | `(photographer_id, slug)` unique |
| `portfolio_images` | Portfolio images per segment | `segment_id`, `status`, `sort_order` |
| `service_reviews` | Customer reviews | `reviewer_user_id`, `(photographer_id, service_id)`, `status` |
| `photographer_services` | Photographer ↔ Service | `(photographer_id, service_id)` unique |
| `photographer_phones` | Photographer ↔ Smartphone Model | `(photographer_id, model_id)` unique |
| `services` | Master services | `slug` unique, `status`, `sort_order` |
| `states` / `cities` | Locations | `slug` unique, `is_active`, `sort_order` |
| `smartphone_brands` / `smartphone_models` | Device master data | `slug` unique, `status`, `sort_order` |
| `homepage_banners` / `homepage_featured_items` / `homepage_sections` | Homepage CMS | `is_active`, `sort_order` |
| `site_settings` | Key-value (logo, favicon) | `key` unique |
| `blog_posts` / `landing_pages` | CMS content | `slug` unique, `status`, `is_indexable` |

### 9.2 RLS Policies (from migration 0002)

- **Public (`anon`)**: Read only `approved` photographers, `published` packages, `approved` portfolio images, `active` master data
- **Photographer (`authenticated`)**: Full CRUD on own rows via `is_photographer_owner()`
- **Admin (`service_role` / `is_admin()`)**: Full access on all tables
- **Reviewers**: Read own reviews + `approved` public reviews; insert own

### 9.3 Database Triggers (migrations 0005, 0009, 0011, 0012, 0018)

| Trigger | Purpose |
|---------|---------|
| `assign_default_role` | Sets `app_metadata.role` from `user_metadata.signup_role` on signup |
| `stamp_photographer_review_dates` | Sets `submitted_at`/`approved_at` on status change |
| `validate_package_publish_images` | Blocks `published` without banner image |
| `guard_package_owner_changes` | Enforces photographer status transitions, prevents direct publish |
| `guard_package_image_owner_changes` | Published package image changes → `pending_review` |
| `guard_portfolio_image_owner_changes` | Portfolio images start `pending_review`; only admin changes status |
| `guard_photographer_privileged_columns` | Blocks photographer from changing `status`, `user_id`, `slug` after setup |
| `guard_photographer_child_locked` | Rejected/inactive photographers cannot modify child rows |
| `guard_photographer_service_active` / `guard_photographer_phone_active` | New links must point to active master data |
| `enforce_package_base_offer_price` | Maintains `base_price >= offer_price` |

### 9.4 Connection Pooling

```typescript
// src/db/index.ts:15-20
postgres(connectionString, {
  prepare: false,      // Required for Supabase transaction pooler (port 6543)
  max: 5,              // Small pool per serverless instance
  idle_timeout: 20,    // Release quickly
  connect_timeout: 10,
})
```

---

## 10. Authentication and Permission Architecture Overview

### 10.1 Role Model

```
app_metadata.role (set by service role / triggers):
  ├── "admin"       → Full access, admin panel
  ├── "photographer" → Photographer panel, own data
  └── "customer"    → Review submission, own reviews
```

### 10.2 Permission Enforcement Layers

1. **Middleware** (`proxy.ts`): Route-level role check via `getClaims()` (fast, no DB)
2. **Layout Guards** (`RoleGuard`): Server Component `requireRole()` → redirects
3. **Server Actions**: `asAdmin` / `asPhotographer` → `withUser` → DB transaction as user
4. **RLS Policies**: PostgreSQL enforces row-level access
5. **Database Triggers**: Block privileged column changes, enforce state machines

### 10.3 Session Management

- Supabase SSR (`@supabase/ssr`) with cookie-based sessions
- `getUser()` memoized per request via React `cache()`
- `getClaims()` in middleware refreshes expired tokens
- Logout: `supabase.auth.signOut({ scope: "local" })`

---

## 11. External Services and Integrations

| Service | Purpose | Integration |
|---------|---------|-------------|
| **Supabase** | Auth (email/password, Google OAuth, OTP), Postgres (local), Realtime (unused) | `@supabase/ssr`, `@supabase/supabase-js`, local Docker |
| **Cloudflare R2** | Image storage (S3-compatible) | `@aws-sdk/client-s3`, custom `src/lib/r2.ts` |
| **Sharp** | Image processing (validate, strip EXIF, resize, WebP) | `sharp` package, `src/lib/image.ts` |
| **Tiptap** | Rich text editor (blog, landing pages) | `@tiptap/react`, `@tiptap/starter-kit`, extensions |
| **Google OAuth** | Social login | Supabase Auth provider config |
| **Local SMTP** | Dev email testing (port 54324) | Supabase local config |

**UNKNOWN**: Production email provider, production Supabase project, CDN configuration beyond R2.

---

## 12. Dependency Inventory

### 12.1 Production Dependencies (30)

| Package | Version | Purpose | Used In |
|---------|---------|---------|---------|
| `next` | 16.4.6 | Framework | All |
| `react`, `react-dom` | 19.3.0 | UI | All |
| `@supabase/ssr` | 0.12.7 | SSR auth | `src/lib/supabase/server.ts`, `proxy.ts` |
| `@supabase/supabase-js` | 2.119.2 | Auth admin, client | Auth routes, `photographer-profile.ts` |
| `drizzle-orm` | 0.45.4 | ORM | `src/db/*`, all data layers |
| `postgres` | 4.1.1 | Postgres driver | `src/db/index.ts`, scripts |
| `@aws-sdk/client-s3` | 3.1176.0 | R2 client | `src/lib/r2.ts`, scripts |
| `sharp` | 0.35.5 | Image processing | `src/lib/image.ts`, `scripts/seed-dev.mjs` |
| `@tiptap/*` | 3.35.1 | Rich text editor | `src/components/RichTextEditor.tsx` |
| `marked` | 18.3.0 | Markdown → HTML | `src/lib/rich-text.ts` |
| `dotenv` | 18.0.10 | Env loading | Scripts only |

### 12.2 Dev Dependencies (10)

| Package | Version | Purpose |
|---------|---------|---------|
| `typescript` | 5.x | Type checking |
| `eslint`, `eslint-config-next` | 9 / 16.4.6 | Linting |
| `tailwindcss`, `@tailwindcss/turbopack` | 4.3.3 | Styling + Turbopack |
| `drizzle-kit` | 0.31.11 | Migrations |
| `@types/node`, `@types/react`, `@types/react-dom` | 20/19 | Types |

### 12.3 Observations

- **No test runner** (vitest/jest/playwright) in dependencies — test scripts exist but run manually
- **No monitoring/APM** (Sentry, Datadog, etc.)
- **No background job library** (Bull, pg-boss, etc.) — cron/cleanup via manual scripts
- **Potentially unused**: `dotenv` only in scripts (could be devDependency), `marked` only in `rich-text.ts` for markdown paste
- **No duplicate libraries** detected

---

## 13. Existing Optimisation Mechanisms

| Mechanism | Status | Evidence |
|-----------|--------|----------|
| **Lazy Loading / Code Splitting** | ✅ Implemented | Next.js App Router automatic; `Suspense` boundaries in pages |
| **Dynamic Imports** | ✅ Implicit | Next.js automatic for client components |
| **Image Compression** | ✅ Implemented | Sharp: validate, strip EXIF, resize ≤2400px, WebP q82 (`src/lib/image.ts`) |
| **Responsive Images** | ⚠️ Partial | `Photo` component uses `sizes` prop; no `srcSet` generation |
| **Browser Caching** | ✅ Implemented | R2 `Cache-Control: public, max-age=31536000, immutable`; unique keys per upload |
| **Server Caching** | ✅ Implemented | Next.js `cacheLife("public")` + `cacheTag("public")`; 5m stale / 1h revalidate / 24h expire |
| **API Caching** | ✅ Implemented | Public reads cached; `updateTag("public")` invalidation on writes |
| **Pagination** | ✅ Implemented | `PAGE_SIZE=12`; `Pagination` component; keyset-style offset |
| **Request Deduplication** | ⚠️ Partial | React `cache()` memoizes `getUser()` per request; DB queries not deduplicated across parallel sections |
| **Database Indexing** | ✅ Implemented | Comprehensive indexes on all FK, status, slug, sort columns (migration 0000) |
| **Connection Pooling** | ✅ Implemented | `postgres` pool: max=5, idle_timeout=20s, prepare=false for Supabase pooler |
| **Rate Limiting** | ✅ Implemented | Shared PG (auth) + in-memory (authed actions) |
| **Logging Controls** | ❌ Missing | Console only; no structured logging, levels, or sampling |
| **Error Monitoring** | ❌ Missing | No Sentry/APM integration |
| **Build Optimisation** | ✅ Implemented | `output: "standalone"`, `inlineCss: true`, `cacheComponents: true`, `partialPrefetching: true` |

---

## 14. Confirmed Architectural Concerns

### ARCH-001: In-Memory Rate Limiting Doesn't Scale Across Instances
- **Severity**: HIGH
- **Location**: `src/lib/rate-limit.ts:7-21`
- **Evidence**: `hits` Map is per-process; multiple containers/instances = N× budget for authenticated actions (uploads, reviews)
- **Impact**: Brute-force protection weakened under horizontal scaling
- **Recommendation**: Migrate authenticated rate limiting to shared PostgreSQL (like `sharedRateLimit` for auth)

### ARCH-002: `photographer_devices` Table in Migration vs `photographer_phones` in Code
- **Severity**: MEDIUM
- **Location**: Migration `0000_free_scarlet_spider.sql:119-124` vs all code references
- **Evidence**: Migration creates `photographer_devices`; Drizzle schema uses `photographer_phones`; seed script inserts into `photographer_phones`
- **Impact**: Migration would fail on clean DB; code expects different table name
- **Recommendation**: Align migration to `photographer_phones` or add rename migration

### ARCH-003: Duplicated Query Logic Between Admin/Photographer Data Layers
- **Severity**: MEDIUM
- **Location**: `src/lib/admin-data.ts` vs `src/lib/photographer.ts`
- **Evidence**: Both fetch photographer + services + packages + images + phones with similar patterns but different selects/joins
- **Impact**: Maintenance burden; risk of divergence
- **Recommendation**: Extract shared query builders or repository functions

### ARCH-004: No Background Job Infrastructure
- **Severity**: MEDIUM
- **Location**: `scripts/r2-orphans.mjs`, `scripts/seed-dev.mjs`, `scripts/export-master-data.mjs`
- **Evidence**: Cleanup, seeding, exports are manual CLI scripts; no cron, no queue
- **Impact**: Operational tasks require manual execution; R2 orphan cleanup not automated
- **Recommendation**: Add pg-boss or similar for scheduled jobs; automate R2 cleanup

### ARCH-005: Missing Test Runner and CI Integration
- **Severity**: MEDIUM
- **Location**: `package.json`, `scripts/test-*.mjs`
- **Evidence**: 15 test scripts exist but no vitest/jest/playwright; no `npm test` script
- **Impact**: No automated regression testing; tests run manually
- **Recommendation**: Add vitest + Playwright; integrate in CI

### ARCH-006: No Structured Logging / Error Monitoring
- **Severity**: MEDIUM
- **Location**: Throughout (console.error only)
- **Evidence**: `console.error` calls in upload routes, rate limit fallback, auth callbacks
- **Impact**: No production visibility into errors, performance, or security events
- **Recommendation**: Add structured logger (pino) + Sentry or similar

### ARCH-007: Free-Text Search Uncached (By Design) But No Query Complexity Limits
- **Severity**: LOW
- **Location**: `src/lib/public.ts:195-200`
- **Evidence**: `searchPackages` uses `dynamic()` for `q` param; no max results cap beyond `PAGE_SIZE`
- **Impact**: Expensive ILIKE queries possible on high traffic
- **Recommendation**: Add query length limit, consider full-text search (PostgreSQL tsvector)

### ARCH-008: React `cache()` Only Memoizes Per Request, Not Across Requests
- **Severity**: LOW
- **Location**: `src/lib/auth.ts:26-30`
- **Evidence**: `getUser` uses `cache()`; helps within single render but not across requests
- **Impact**: Minor — each request still hits Supabase Auth
- **Recommendation**: Consider short TTL cache for `getUser` if auth becomes bottleneck

---

## 15. Potential Concerns Requiring Further Investigation

| ID | Category | Description | Next Steps |
|----|----------|-------------|------------|
| POT-001 | PERF | `searchPackages` LATERAL joins + ILIKE on free text may be slow at scale | Load test with 100k+ packages; analyze query plans |
| POT-002 | DB | `withAnon` sets `role anon` per transaction — overhead of role switch | Benchmark connection pool contention under load |
| POT-003 | SEC | `proxy.ts` validates slugs via DB on every request for dynamic routes | Consider caching slug existence in Redis or edge middleware |
| POT-004 | AUTH | Google OAuth `prompt: "select_account"` forces account picker every time | Review UX vs security tradeoff |
| POT-005 | INFRA | Docker `standalone` output + Supabase local — production deployment untested | Verify production Supabase + R2 + Vercel/Cloud Run deploy |
| POT-006 | DB | `photographer_phones` limit of 2 enforced in app + DB check — race condition possible | Add unique partial index or advisory lock |
| POT-007 | API | No API versioning; all routes at `/api/*` | Plan versioning strategy before public API |
| POT-008 | SEC | `TRUSTED_PROXY_HOPS` defaults to 1 — may be wrong behind some CDNs | Document and verify for production |
| POT-009 | PERF | `getCoverage` runs complex grouped query on every listing page | Consider materialized view or cached aggregation |
| POT-010 | ARCH | Empty `src/services`, `src/hooks`, `src/types` directories — unclear purpose | Remove or document intended use |

---

## 16. Unknowns and Unavailable Information

| Item | Status | Notes |
|------|--------|-------|
| Production hosting platform | UNKNOWN | Dockerfile exists but no deploy config (Vercel, AWS, GCP, etc.) |
| Production Supabase project | UNKNOWN | Local config only; no prod URL/keys in repo |
| CDN configuration | UNKNOWN | R2 public URL used directly; no CloudFront/Cloudflare CDN in front |
| Error monitoring | NOT FOUND | No Sentry, Datadog, or similar |
| Structured logging | NOT FOUND | Console only |
| Background job scheduler | NOT FOUND | Manual scripts only |
| Test coverage | UNKNOWN | No test runner configured |
| CI/CD pipeline | UNKNOWN | No `.github/workflows` inspected |
| Secrets management | UNKNOWN | `.env.local` for local; production unknown |
| Email provider (production) | UNKNOWN | Local SMTP only |
| Analytics / tracking | UNKNOWN | No GA, Plausible, or similar in code |
| Webhook integrations | NOT FOUND | None detected |

---

## 17. Recommended Focus for Phases 2–5

### Phase 2: Performance Audit
1. Load test `searchPackages` with realistic data volumes
2. Analyze `getCoverage` query performance on listing pages
3. Evaluate `withAnon` role-switch overhead under concurrency
4. Review image delivery: R2 → browser (no CDN), responsive images
5. Audit bundle size: Tiptap, Sharp (server-only), `@aws-sdk`

### Phase 3: Security Audit
1. Penetration test auth flows (rate limits, OTP, OAuth, session handling)
2. Verify RLS + trigger coverage: attempt privilege escalation as photographer
3. Audit image upload: Sharp validation, R2 key generation, CSRF
4. Review `TRUSTED_PROXY_HOPS` and middleware security headers
5. Check for IDOR in admin/photographer actions (already protected by RLS)

### Phase 4: Database Audit
1. Verify all migrations apply cleanly on empty DB (fix `photographer_devices` vs `photographer_phones`)
2. Analyze index usage: `pg_stat_user_indexes` on production-like data
3. Review connection pooling: `max=5` vs expected concurrent requests
4. Audit trigger logic: `guard_package_owner_changes` state machine completeness
5. Plan for partitioning `service_reviews`, `portfolio_images` if growth demands

### Phase 5: Operational Readiness
1. Add structured logging (pino) + error monitoring (Sentry)
2. Implement background job queue (pg-boss) for:
   - R2 orphan cleanup (daily)
   - Search index updates (if adding full-text)
   - Email notifications (future)
3. Add test runner (vitest + Playwright) + CI pipeline
4. Document production deployment: Supabase prod, R2 prod, Docker/standalone deploy target
5. Add health check endpoint (`/api/health`) for load balancer
6. Implement feature flags for gradual rollouts

---

## 18. Final Verification

**Confirmed**: No files were modified during this audit. No dependencies were installed or updated. No database writes or migrations were executed. The repository's working tree remains unchanged.

**Inspection Activities Completed**:
- Full source code review (all `src/` directories)
- All package manifests and configuration files
- Database schema (Drizzle + Supabase migrations)
- Authentication flows (all portals)
- Admin, photographer, and public page implementations
- Server actions and API routes
- Middleware and authorization
- Image upload and processing pipeline
- Caching and revalidation strategy
- Rate limiting implementation
- Seed and utility scripts

**Total Findings**: 8 Confirmed (ARCH-001 to ARCH-008) + 10 Potential (POT-001 to POT-010)

**Report Location**: `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md`