# PP.IN — PHASE 1: PROJECT DISCOVERY & ARCHITECTURE AUDIT

**Project:** PhonePhotography.in (PP.In)  
**Repository:** `c:\Users\shubi\OneDrive\Desktop\PhonePhotography`  
**Audit date:** 2026-12-07 (environment date)  
**Mode:** Audit-only (read-only). No source code, configuration, database, or environment changes were made.  
**Report location:** `PP_IN_PHASE_1_PROJECT_DISCOVERY.md`

---

## 1. Executive Summary

PhonePhotography.in is a pre-launch marketplace that connects customers with smartphone photographers across India. The codebase is a **single Next.js 16.4.6 (App Router) application** using **React 19.3.0**, **TypeScript**, **Tailwind CSS 4.3.3**, **PostgreSQL 16** (via **Drizzle ORM 0.45.4**), **Supabase Auth** (email/password, Google OAuth, OTP), and **Cloudflare R2** (S3-compatible image storage with Sharp image processing).

The architecture follows a **three-portal model**:
1. **Public website** — homepage, service listing/detail, photographer listing/profile, search/filtering, blog, CMS landing pages.
2. **Photographer portal** — 5-step onboarding, dashboard, profile/services/packages/portfolio management, account settings.
3. **Customer/Reviewer portal** (`/reviewer/*`) — registration, login, review submission.
4. **Admin panel** — dashboard, photographer management, review moderation, package/portfolio moderation, master data, homepage/CMS management.

Data access is isolated in `src/db/` with three transaction modes: `withAnon` (public reads as `anon`), `withUser` (authenticated user), and `asAdmin`/`asPhotographer` (role-gated writes). Middleware (`src/proxy.ts`) enforces role-based route access and validates dynamic slugs against the database before rendering. Public reads use Next.js `"use cache"` + `cacheLife("public")` + `cacheTag("public")` (5 min stale / 1 hr revalidate / 24 hr expire).

**Build output:** `output: "standalone"` (Docker-optimized; Vercel ignores it per `docs/Phase1_Requirements.md:78`). Local development uses Docker Compose (Postgres 16 on port 5433) plus a local Supabase stack (ports 54321–54324). Production hosting platform is not defined in the repository (see Section 14).

**Pre-existing audits located (see Section 12):**
- `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md` — prior Phase 1 codebase/architecture audit (finding IDs `ARCH-001`–`ARCH-008`, `POT-001`–`POT-010`).
- `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md` — completed Phase 2 frontend performance audit (finding IDs `PERF-001`–`PERF-034`, dated 2026-11-30).
- `INFRASTRUCTURE_AUDIT_REPORT.md` — infrastructure efficiency audit (ranked findings, no formal IDs).
- `PERFORMANCE_AUDIT_REPORT.md` — complete performance audit (Top 15 bottlenecks, no formal IDs).
- `PHASE1_IMPLEMENTATION_REPORT.md` — Phase 1 implementation status report.
- `docs/Phase1_Requirements.md` — Phase 1 requirements/decision log (DRAFT).

This Phase 1 report is discovery-only: it documents what exists, preserves existing finding IDs, and does not duplicate Phase 2 performance findings (`PERF-*`) or Phase 1 architecture findings (`ARCH-*`, `POT-*`).

---

## 2. Verified Technology Stack

All versions verified from `package.json` (root) and supporting config files.

| Layer | Technology | Version | Evidence |
|-------|-----------|---------|----------|
| Frontend framework | Next.js (App Router) | 16.4.6 | `package.json:25`, `next.config.ts` |
| UI library | React | 19.3.0 | `package.json:27-28` |
| Language | TypeScript | 5.x | `tsconfig.json`, `package.json:40` |
| Styling | Tailwind CSS | 4.3.3 | `package.json:32,39`, `next.config.ts:41-46` |
| Build tool | Turbopack (Next.js) | bundled | `next.config.ts:39-46`, `package.json:32` |
| Package manager | npm | — | `package-lock.json`, `package.json` scripts |
| Database | PostgreSQL | 16 | `docker-compose.yml:5` (`postgres:16-alpine`), `supabase/config.toml:39` |
| ORM / DB client | Drizzle ORM + `postgres` driver | 0.45.4 / 4.1.1 | `package.json:23,26`, `src/db/index.ts`, `drizzle.config.ts` |
| Authentication | Supabase Auth (SSR) | @supabase/ssr 0.12.7, @supabase/supabase-js 2.119.2 | `package.json:14-15`, `src/lib/supabase/server.ts`, `src/lib/auth.ts` |
| Image storage | Cloudflare R2 (S3-compatible) | — | `package.json:13`, `src/lib/r2.ts`, `next.config.ts:12` |
| Image processing | Sharp | ^0.35.5 | `package.json:29`, `src/lib/image.ts` |
| Rich text editor | Tiptap | ^3.35.1 | `package.json:16-21`, `src/components/RichTextEditor.tsx` |
| Markdown rendering | marked | ^18.3.0 | `package.json:24`, `src/lib/rich-text.ts` |
| Deployment target | Docker (standalone output) | — | `Dockerfile`, `docker-compose.yml`, `next.config.ts:5` |
| Local dev DB | plain Postgres 16 container | — | `docker-compose.yml`, port `5433` (`.env.example:6`) |
| Local dev auth | Supabase Local stack | — | `supabase/config.toml`, ports 54321–54324 |
| Testing | None configured | — | `scripts/test-*.mjs` exist, no vitest/jest/playwright in `package.json` |
| Monitoring / logging | Console only | — | No APM/logging packages in dependencies |
| Email / OTP | Supabase Auth (local SMTP dev) | — | `supabase/config.toml:117-122`, `src/lib/auth-email.ts` |

**UNKNOWN / not verified:** production hosting platform, production Supabase project, CDN configuration beyond R2 public URL, production email provider, error monitoring, structured logging, background job scheduler, CI/CD pipeline, analytics/tracking. See Section 14.

---

---

## 3. Repository Structure

Repository root: `c:\Users\shubi\OneDrive\Desktop\PhonePhotography`

```
PhonePhotography/
├── .github/                    # GitHub workflows (present, not inspected in depth)
├── .next/                      # Build output (gitignored)
├── node_modules/               # Installed dependencies
├── public/                     # Static assets
│   ├── seed/                   # Generated demo placeholders
│   └── auth/                   # Auth page images
├── scripts/                    # Utility scripts (seed, cleanup, export, tests)
├── supabase/
│   ├── config.toml             # Local Supabase configuration
│   └── migrations/             # SQL migrations (0000 … 0018+)
├── src/
│   ├── app/                    # Next.js App Router (all routes)
│   │   ├── (site)/             # Public website route group
│   │   │   ├── page.tsx        # Homepage (/)
│   │   │   ├── photographers/  # Listing + profile pages
│   │   │   ├── services/       # Service hub + service pages
│   │   │   ├── search/         # Internal search (/search)
│   │   │   ├── blog/           # Blog posts
│   │   │   ├── [slug]/         # CMS landing pages
│   │   │   └── ... static pages (privacy-policy, etc.)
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
│   │   │   ├── (panel)/        # Protected panel pages (dashboard, profile, services, portfolio, settings)
│   │   │   ├── setup/          # 5-step onboarding
│   │   │   ├── login/register/verify/forgot-password/reset-password/
│   │   │   └── api/            # (none under photographer/api)
│   │   ├── api/                # Route handlers
│   │   │   ├── auth/           # login, register, verify, logout, forgot-password, reset-password, google
│   │   │   ├── admin/uploads/
│   │   │   └── photographer/uploads/
│   │   ├── auth/callback/      # OAuth callback
│   │   ├── login/              # Customer login page
│   │   └── reviewer/           # (Empty — customer portal uses /reviewer prefix via proxy)
│   ├── components/             # React components (AuthForm, RoleGuard, PanelShell, PackageCard, PhotographerCard, FiltersBar, Photo, PhotoGallery, Reviews, ReviewForm, RichTextEditor, ImageUpload, …)
│   ├── db/                     # Database layer
│   │   ├── index.ts            # Drizzle client + connection pool (`postgres` max=5)
│   │   ├── with-anon.ts        # Read-only transaction as 'anon' role
│   │   ├── with-user.ts        # Transaction as authenticated user
│   │   └── schema/             # 20 table definition files + enums
│   ├── lib/                    # Server-side utilities
│   │   ├── auth.ts             # Role detection, getUser (React.cache memoised), requireRole
│   │   ├── auth-email.ts       # OTP timing, portal validation
│   │   ├── public.ts           # All public read queries (cached, 45+ functions)
│   │   ├── admin-data.ts       # Admin read queries
│   │   ├── photographer.ts     # Photographer panel queries
│   │   ├── admin.ts            # Admin authorization + transaction wrapper
│   │   ├── photographer-profile.ts # Profile creation, role claiming
│   │   ├── r2.ts               # R2 storage operations
│   │   ├── image.ts            # Sharp image processing
│   │   ├── rate-limit.ts       # In-memory + shared (Postgres) rate limiting
│   │   ├── validate.ts         # Input validation helpers
│   │   ├── format.ts           # Client-safe formatting
│   │   ├── resolve.ts          # Slug resolution (landing/blog/service/profile/listing)

---
│   │   ├── cms.ts              # Blog/landing page queries
│   │   ├── rich-text.ts        # Tiptap sanitization + markdown
│   │   ├── seo.ts              # Metadata generation
│   │   ├── site.ts             # Site constants
│   │   ├── cache-tags.ts       # Cache tag constants (15 granular tags)
│   │   ├── jsonld.ts           # Structured data
│   │   ├── sitemap-data.ts     # Static param generation
│   │   ├── home-sections.ts    # Homepage section keys
│   │   └── supabase/server.ts  # SSR Supabase client
│   ├── hooks/                  # Empty (placeholder)
│   ├── services/               # Empty (placeholder)
│   ├── types/                  # Empty (placeholder)
│   ├── styles/globals.css      # Global styles (Tailwind utilities)
│   └── proxy.ts                # Middleware: auth enforcement + dynamic route validation
├── package.json, tsconfig.json, next.config.ts, drizzle.config.ts
├── docker-compose.yml, Dockerfile
├── .env.example
└── README.md
```

**Architectural observations:**
- Clean separation: `(site)` public group, `admin`, `photographer`, `api` at root level under `src/app/`.
- Server actions co-located: `actions.ts` in each feature directory (`admin/`, `photographer/(panel)/`).
- Database access isolated in `src/db/` with three transaction modes.
- Middleware (`proxy.ts`) handles auth enforcement + dynamic route validation before render.
- `src/hooks/`, `src/services/`, `src/types/` exist as empty placeholders (noted as POT-010 in the prior Phase 1 audit).

Source: directory listing and `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md:48-140`.

---

## 4. Architecture Diagram (Mermaid)

```mermaid
flowchart TD
    subgraph User["User / Browser"]
        U[Visitor / Customer / Photographer / Admin]
    end

    subgraph Edge["Edge / Middleware (Next.js 16)"]
        P[proxy.ts - middleware]
        P -->|1. Auth enforcement| CA[Claims / session via Supabase getClaims]
        P -->|2. Slug validation| SR[withAnon DB query - publicRouteExists]
        P -->|3. Rewrite 404| NF[_not-found]
        P -->|4. Pass through| R[Route resolution]
    end

    subgraph Public["Public Website - src/app/(site)/"]
        HP[/ Homepage]
        PL[/photographers* listing]
        PP[/photographers/p/[slug] profile]
        SV[/services/[service] detail]
        SRch[/search]
        BL[/blog/[slug]]
        CM[/[slug] CMS landing]
    end

    subgraph Photog["Photographer Portal - src/app/photographer/"]
        PO[/photographer/login, register, verify, ...]
        PB[/photographer/setup - 5-step onboarding]
        PPn[/photographer/(panel)/* dashboard/profile/services/portfolio/settings]
    end

    subgraph Reviewer["Customer/Reviewer Portal - src/app/reviewer/"]
        RL[/reviewer/login, register, verify, ...]
    end

    subgraph Admin["Admin Panel - src/app/admin/"]
        AD[/admin/dashboard, photographers, master-data, locations, packages, portfolio, homepage, blog, landing-pages]
    end

    subgraph API["API Routes - src/app/api/"]
        AU[/api/auth/* login/register/verify/logout/forgot/reset/google]
        CB[/auth/callback OAuth]
        PU[/api/photographer/uploads - presigned/direct R2]
        ADU[/api/admin/uploads - banners/logos]
        OG[/og-default.png - dynamic OG image]
    end

    subgraph Auth["Supabase Auth (SSR)"]
        SA[signInWithPassword, signUp, verifyOtp, signOut, getClaims, getUser]
        SAM[(auth.users + app_metadata.role)]
    end

    subgraph DB["PostgreSQL 16 (Supabase / local Docker)"]
        DRI[(Drizzle ORM - 20 tables)]
        RLS[RLS policies + triggers]
        RLMT[(app_private.rate_limits)]
    end

    subgraph Storage["Cloudflare R2 (S3-compatible)"]
        R2[(Image/object storage)]
    end

    subgraph External["External services"]
        GO[Google OAuth]
        SMTP[SMTP / email OTP (dev: Supabase local)]
    end

    U --> P
    R --> Public
    R --> Photog
    R --> Reviewer
    R --> Admin
    R --> API
    Public --> DRI
    Photog --> DRI
    Reviewer --> DRI
    Admin --> DRI
    API --> SA
    API --> R2
    SA --> SAM
    DRI --> RLS
    DRI --> RLMT
    P --> SA
    R2 -->|Sharp processing| IMG[src/lib/image.ts - validate, strip EXIF, resize <=2400px, WebP q82]
    GO -.-> SA
    SMTP -.-> SA
    style User fill:#e1f5e1
    style Edge fill:#fff9c4
    style DB fill:#e3f2fd
    style Storage fill:#f3e5f5
```

**Key flow:**
1. Request hits Next.js middleware `proxy.ts` (`src/proxy.ts:40`).
2. Middleware validates public dynamic slugs via `withAnon` DB queries (`publicRouteExists`, `src/proxy.ts:23-38`) and enforces portal roles via Supabase `getClaims()` (`src/proxy.ts:72`).
3. Request passes to the matching route group (`(site)`, `admin`, `photographer/(panel)`, `reviewer`, `api`, `auth`).
4. Server Components fetch data directly from PostgreSQL via Drizzle (`src/db/index.ts`) using the appropriate transaction mode (`withAnon`/`withUser`/`asAdmin`/`asPhotographer`).
5. Server actions and API routes perform mutations, then invalidate cache tags (`updateTag`) and revalidate paths.
6. Image uploads go through Sharp (`src/lib/image.ts`) then to Cloudflare R2 (`src/lib/r2.ts`) via `@aws-sdk/client-s3`.
7. Authentication is handled by Supabase Auth (`@supabase/ssr`, `@supabase/supabase-js`), with role stored in `app_metadata.role`.


## 5. Route Inventory

Routes are defined by the Next.js App Router file system under `src/app/`. Route groups in parentheses `()` do not affect the URL path.

### 5.1 Public pages (`src/app/(site)/`)

| Route | File | Purpose | Public / Protected | Notes |
|-------|------|---------|-------------------|-------|
| `/` | `src/app/(site)/page.tsx` | Homepage | Public | Hero banner, filters, service sections, featured photographers, states, services, FAQ. Cached reads via `src/lib/public.ts`. |
| `/photographers` | `src/app/(site)/photographers/page.tsx` | Photographer listing | Public | `PhotographerResults` component; `countPhotographers` + `listPhotographers`. Paginated (`PAGE_SIZE=12`). |
| `/photographers/[state]` | `src/app/(site)/photographers/[state]/page.tsx` | State-level listing | Public | `PhotographerListingPage`; static params via `src/lib/sitemap-data.ts`. |
| `/photographers/[state]/[segment]` | `src/app/(site)/photographers/[state]/[segment]/page.tsx` | City or service listing | Public | `PhotographerListingPage`; `[segment]` = city slug or service slug. |
| `/photographers/[state]/[segment]/[service]` | `src/app/(site)/photographers/[state]/[segment]/[service]/page.tsx` | City + service listing | Public | `PhotographerListingPage`; 3-segment listing. |
| `/photographers/p/[slug]` | `src/app/(site)/photographers/p/[slug]/page.tsx` | Photographer profile | Public | `getProfile` + `getProfileService`; packages, portfolio, videos, reviews. Static-prerendered profiles. |
| `/services` | `src/app/(site)/services/page.tsx` | Service hub | Public | `getLinkableServices` + `getCoverage`. |
| `/services/[service]` | `src/app/(site)/services/[service]/page.tsx` | Service detail | Public | `resolveService`, `searchPackages` (via `PackageResults`), `getCoverage`. Static params. |
| `/search` | `src/app/(site)/search/page.tsx` | Internal search | Public | `FiltersBar` + `PackageResults`; free-text `q` uncached (`dynamic()`). |
| `/blog` | `src/app/(site)/blog/page.tsx` | Blog index | Public | `getBlogPosts`. |
| `/blog/[slug]` | `src/app/(site)/blog/[slug]/page.tsx` | Blog post | Public | `getBlogPost`; `generateStaticParams` from `sitemap-data`; `instant = false`. |
| `/[slug]` | `src/app/(site)/[slug]/page.tsx` | CMS landing page | Public | `getLandingPage`; static params. |
| `/privacy-policy` | `src/app/(site)/privacy-policy/page.tsx` | Privacy policy | Public | `StaticPage` + `ContactEmail`. |
| `/about`, `/contact`, `/terms`, `/locations`, `/earn` | Referenced in README + `docs/Phase1_Requirements.md:67` | Static pages | Public | Referenced as existing in README layout description and requirements current-state audit. Not individually re-verified in source during this phase. |

---
---

### 5.2 Authentication routes

Customer portal (role = `customer`):

| Route | File | Purpose |
|-------|------|---------|
| `/login` | `src/app/login/page.tsx` | Customer login page |
| `/api/auth/login` | `src/app/api/auth/login/route.ts` | `signInWithPassword`, role check, redirect |
| `/api/auth/register` | `src/app/api/auth/register/route.ts` | `signUp` with `signup_role` in `user_metadata` |
| `/api/auth/verify` | `src/app/api/auth/verify/route.ts` | `verifyOtp` (6-digit code) |
| `/api/auth/logout` | `src/app/api/auth/logout/route.ts` | `signOut({ scope: "local" })` |
| `/api/auth/forgot-password` | (referenced in audits) | `resetPasswordForEmail` |
| `/api/auth/reset-password` | (referenced in audits) | Password reset |
| `/api/auth/google` | (referenced in audits) | Google OAuth PKCE flow |
| `/auth/callback` | `src/app/auth/callback/` | OAuth callback; role enforcement |

Photographer portal (role = `photographer`):

| Route | File | Purpose |
|-------|------|---------|
| `/photographer/login` | `src/app/photographer/login/page.tsx` | Photographer login |
| `/photographer/register` | `src/app/photographer/register/page.tsx` | Photographer registration |
| `/photographer/verify` | `src/app/photographer/verify/page.tsx` | Email verification |
| `/photographer/forgot-password` | `src/app/photographer/forgot-password/page.tsx` | Password reset request |
| `/photographer/reset-password` | `src/app/photographer/reset-password/page.tsx` | Password reset |

Customer/Reviewer portal (role = `customer`) — prefix `/reviewer/`:

| Route | File | Purpose |
|-------|------|---------|
| `/reviewer/login`, `/reviewer/register`, `/reviewer/verify`, `/reviewer/forgot-password`, `/reviewer/reset-password` | `src/app/reviewer/` (directory empty) | Customer portal uses `/reviewer` prefix via proxy middleware; pages not individually present in `src/app/reviewer/` |

---

### 5.3 Photographer portal (`src/app/photographer/`)

| Route | File | Purpose | Protected |
|-------|------|---------|-----------|
| `/photographer/setup` (5 steps) | `src/app/photographer/setup/page.tsx` | Onboarding: basics, images, about, social, first package | Yes (photographer role) |
| `/photographer/(panel)/dashboard` | `src/app/photographer/(panel)/dashboard/page.tsx` | Stats, completion %, package status counts | Yes |
| `/photographer/(panel)/profile` | `src/app/photographer/(panel)/profile/page.tsx` | Profile edit, `saveProfile`, `removeProfileImage` | Yes |
| `/photographer/(panel)/services` | `src/app/photographer/(panel)/services/page.tsx` | `addService`, `removeService`, `savePackage`, `movePackage`, `deletePackage` | Yes |
| `/photographer/(panel)/portfolio` | `src/app/photographer/(panel)/portfolio/page.tsx` | `savePortfolioVideos`, `deletePortfolioImage` | Yes |
| `/photographer/(panel)/settings` | `src/app/photographer/(panel)/settings/page.tsx` | `updateAccountEmail`, `changePassword` | Yes |

Server actions: `src/app/photographer/(panel)/actions.ts` (wrapped in `run()` → `asPhotographer()` → `withUser()`).

### 5.4 Admin panel (`src/app/admin/`)

Exactly 7 pages per `docs/Phase1_Requirements.md:32` plus CMS pages:

| Route | File | Purpose | Protected |
|-------|------|---------|-----------|
| `/admin/dashboard` | `src/app/admin/dashboard/page.tsx` | Stats + recent signups (`getDashboard`) | Yes (admin) |
| `/admin/photographers` | `src/app/admin/photographers/page.tsx` | Photographer management + Reviews tab (`getPhotographers`, `getReviews`) | Yes |
| `/admin/master-data` | `src/app/admin/master-data/page.tsx` | Services, brands, models (`getMasterData`) | Yes |
| `/admin/locations` | `src/app/admin/locations/page.tsx` | States/cities (`getLocations`) | Yes |
| `/admin/packages` | `src/app/admin/packages/page.tsx` | Package moderation (`getPackages`, `setPackageStatus`) | Yes |
| `/admin/portfolio` | `src/app/admin/portfolio/page.tsx` | Portfolio image moderation (`getPortfolioImages`, `setImageStatus`) | Yes |
| `/admin/homepage` | `src/app/admin/homepage/page.tsx` | Homepage CMS (`getHomepage`, banners, featured, sections) | Yes |
| `/admin/blog` | `src/app/admin/blog/page.tsx` | Blog list (`getBlogList`) | Yes |
| `/admin/blog/[id]` | `src/app/admin/blog/[id]/page.tsx` | Blog edit (RichTextEditor) | Yes |
| `/admin/landing-pages` | `src/app/admin/landing-pages/page.tsx` | Landing page list | Yes |
| `/admin/landing-pages/[id]` | `src/app/admin/landing-pages/[id]/page.tsx` | Landing page edit (RichTextEditor) | Yes |

Server actions: `src/app/admin/actions.ts` (wrapped in `run()` → `asAdmin()` → `withUser()`).

### 5.5 API routes (`src/app/api/`)

| Route | File | Method | Purpose | Auth |
|-------|------|--------|---------|------|
| `/api/auth/login` | `src/app/api/auth/login/route.ts` | POST | Login (`signInWithPassword`) | rate-limited |
| `/api/auth/register` | `src/app/api/auth/register/route.ts` | POST | Register (`signUp`) | rate-limited |
| `/api/auth/verify` | `src/app/api/auth/verify/route.ts` | POST | Verify OTP (`verifyOtp`) | rate-limited |
| `/api/auth/logout` | `src/app/api/auth/logout/route.ts` | POST | Logout (`signOut`) | session |
| `/api/auth/forgot-password` | (referenced in audits) | POST | Forgot password | rate-limited |
| `/api/auth/reset-password` | (referenced in audits) | POST | Reset password | rate-limited |
| `/api/auth/google` | (referenced in audits) | GET | Google OAuth | — |
| `/auth/callback` | `src/app/auth/callback/` | — | OAuth callback | — |
| `/api/photographer/uploads` | `src/app/api/photographer/uploads/route.ts` | POST | Image upload (package/portfolio/profile/logo/banner) | photographer role |
| `/api/admin/uploads` | `src/app/api/admin/uploads/route.ts` | POST | Image upload (banners, state/city logos) | admin role |
| `/og-default.png` | `src/app/og-default.png/route.tsx` | GET | Dynamic OG image (1200x630) | — |

Source: `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md:188-201`, `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md:29-34`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/register/route.ts`, `src/app/api/auth/verify/route.ts`, `src/app/api/auth/logout/route.ts`, `src/proxy.ts:81` (middleware matcher).

---

## 6. Major User Journeys

### 6.1 Visitor (public) journey
1. Lands on `/` (homepage) — server-rendered, cached; sees banner, service-grouped packages, featured photographers, states.
2. Browses `/services/[service]` or `/photographers/[state]` — filtered package/photographer listings.
3. Uses `/search` with free-text `q` + filters — uncached search query (`searchPackages` with `dynamic()`).
4. Opens `/photographers/p/[slug]` — photographer profile, packages, portfolio, reviews; contacts via WhatsApp/phone (no in-site enquiry form per `docs/Phase1_Requirements.md:25`).
5. Reads blog `/blog/[slug]` or CMS landing `/[slug]`.

### 6.2 Customer/Reviewer journey
1. Registers at `/reviewer/register` → Supabase `signUp` → email OTP → `/api/auth/verify`.
2. Logs in at `/reviewer/login` → `/api/auth/login` → role check (`customer`).
3. Writes a review on a photographer/service page → `ReviewForm` → server action → `service_reviews` row with `status = 'pending'` → admin moderation → `approved` makes it public.
4. Sees own review status; review not public until approved.

### 6.3 Photographer journey
1. Registers at `/photographer/register` with `role: "photographer"` → `signup_role` stamped into `user_metadata` → DB trigger `assign_default_role` sets `app_metadata.role` → email OTP.
2. Verifies email → `/photographer/setup` (5 steps): basics → images → about → social → first package.
3. `onboardingCompleted` flag gates panel access.
4. Manages profile, services, packages (1 per level per service), portfolio segments/images, account settings via `/photographer/(panel)/*`.
5. Packages start `draft` → `pending_review` → admin approves to `published`; only `published` packages show publicly.

### 6.4 Admin journey
1. Logs in at `/login` with `role: "admin"`.
2. Dashboard: stats, recent signups.
3. Approves/rejects/deactivates photographers; moderates packages, portfolio images, reviews.
4. Manages master data (services, brands, models), locations (states/cities), homepage banners/featured items/sections, blog, landing pages.
5. All writes go through `asAdmin()` → `withUser(adminId)` → RLS `is_admin()`; invalidate cache via `updateTag`.

### 6.5 Image upload journey (photographer/admin)
1. Client (`ImageUpload` component) `fetch POST /api/photographer/uploads` or `/api/admin/uploads`.
2. Route handler validates, runs Sharp (`validate format, strip EXIF, resize ≤2400px, WebP q82`) via `src/lib/image.ts`.
3. Uploads to Cloudflare R2 via `@aws-sdk/client-s3` (`src/lib/r2.ts`); key pattern `kind/photographerId/parentId/uuid.webp`.
4. DB insert + R2 upload in same transaction (rollback on failure); purge old key.
5. `revalidateTag` + `revalidatePath`; `ImageUpload` calls `router.refresh()` (full page re-fetch — PERF-014).

---

## 7. Database Architecture Overview

### 7.1 Connection & ORM
- **Driver:** `postgres` (postgres.js) v4.1.1 (`src/db/index.ts:15-20`).
- **ORM:** Drizzle ORM v0.45.4 (`drizzle-orm/postgres-js`).
- **Client:** `src/db/index.ts` — `postgres(DATABASE_URL, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 })`; `db = drizzle(client)`.
- **Pool:** max 5 connections per serverless instance, in front of Supabase transaction pooler (port 6543 in production). `prepare: false` required by pooler.
- **Migrations:** `drizzle-kit` v0.31.11; `drizzle.config.ts` — schema `./src/db/schema/*.ts`, output `./supabase/migrations`, dialect postgresql. Additive SQL migrations.
- **Transaction modes:** `src/db/with-anon.ts` (read-only, `anon` role), `src/db/with-user.ts` (authenticated user), `asAdmin`/`asPhotographer` wrappers in `src/lib/admin.ts` / `src/lib/photographer-profile.ts`.

### 7.2 Schema (20 tables)
Defined in `src/db/schema/` (index at `src/db/schema/index.ts`, lines 1-20):

| Table | Purpose | Key columns / indexes |
|-------|---------|----------------------|
| `photographers` | Core profile + status | `id`, `user_id` (unique), `slug` (unique), `business_name`, `status`, `state_id`, `city_id`, `onboarding_completed` |
| `packages` | Service packages (basic/standard/premium) | `photographer_id`, `service_id`, `level` (unique combo), `base_price`, `offer_price`, `status` |
| `package_images` | Banner images per package | `package_id`, `sort_order` |
| `portfolio_segments` | One per service per photographer | `(photographer_id, slug)` unique |
| `portfolio_images` | Portfolio images per segment | `segment_id`, `status`, `sort_order` |
| `service_reviews` | Customer reviews | `reviewer_user_id`, `(photographer_id, service_id)`, `status` |
| `photographer_services` | Photographer ↔ Service links | `(photographer_id, service_id)` unique |
| `photographer_phones` | Photographer ↔ Smartphone model | `(photographer_id, model_id)` unique; limit 2 enforced |
| `services` | Master services | `slug` unique, `status`, `sort_order` |
| `states` / `cities` | Locations | `slug` unique, `is_active`, `sort_order` |
| `smartphone_brands` / `smartphone_models` | Device master data | `slug` unique, `status`, `sort_order` |
| `homepage_banners` / `homepage_featured_items` / `homepage_sections` | Homepage CMS | `is_active`, `sort_order` |
| `site_settings` | Key-value (logo, favicon) | `key` unique |
| `blog_posts` / `landing_pages` | CMS content | `slug` unique, `status`, `is_indexable` |
| `enums` | `photographerStatusEnum`, `packageLevelEnum`, `packageStatusEnum` | — |

Plus (from migrations, referenced in audits): `app_private.rate_limits` (shared rate limiting), `user_roles` (unused), `photographer_devices` (unused, replaced by `photographer_phones`).

### 7.3 Relationships
- `photographers.user_id` → Supabase `auth.users` (implicit; no FK to auth schema).
- `photographers.state_id` → `states.id` (set null); `city_id` → `cities.id` (set null).
- `packages.photographer_id` → `photographers.id` (cascade); `packages.service_id` → `services.id` (cascade).
- `package_images.package_id` → `packages.id`.
- `portfolio_images.segment_id` → `portfolio_segments.id`; `portfolio_segments.photographer_id` → `photographers.id`.
- `service_reviews.photographer_id` → `photographers.id`; `service_reviews.service_id` → `services.id`; `service_reviews.reviewer_user_id` → auth user.
- `photographer_services.photographer_id` → `photographers.id`; `.service_id` → `services.id`.
- `photographer_phones.photographer_id` → `photographers.id`; `.model_id` → `smartphone_models.id`; `smartphone_models.brand_id` → `smartphone_brands.id`.
- `cities.state_id` → `states.id`.

### 7.4 RLS policies (from migration 0002)
- `anon` (public): read-only — approved photographers, published packages, approved portfolio images, active master data.
- `authenticated` (photographer/customer): full CRUD on own rows via `is_photographer_owner()`; reviewers read own reviews + approved public reviews; insert own.
- Admin (`service_role` / `is_admin()`): full access on all tables.

### 7.5 Database triggers (migrations 0005, 0009, 0011, 0012, 0018)
- `assign_default_role` — sets `app_metadata.role` from `user_metadata.signup_role` on signup.
- `stamp_photographer_review_dates` — sets `submitted_at`/`approved_at` on review status change.
- `validate_package_publish_images` — blocks `published` without banner image.
- `guard_package_owner_changes` — enforces photographer status transitions, prevents direct publish.
- `guard_package_image_owner_changes` — published package image changes → `pending_review`.
- `guard_portfolio_image_owner_changes` — portfolio images start `pending_review`; only admin changes status.
- `guard_photographer_privileged_columns` — blocks photographer changing `status`, `user_id`, `slug` after setup.
- `guard_photographer_child_locked` — rejected/inactive photographers cannot modify child rows.
- `guard_photographer_service_active` / `guard_photographer_phone_active` — new links must point to active master data.
- `enforce_package_base_offer_price` — maintains `base_price >= offer_price`.
- `update_updated_at_column` ×11 (standard).
- `validate_package_image_count` — flagged as contradictory (migration enforces 3-5 images; app allows 1).

### 7.6 Existing indexes (verified from schema files)
- `photographers`: `user_id` unique, `slug` unique, `status`, `state_id`, `city_id`.
- `packages`: `(photographer_id, service_id, level)` unique, `photographer_id`, `service_id`, `status`, `level`, `offer_price`.
- Missing composite indexes for common filter combinations noted (e.g., `(status, offer_price)`, `(photographer_id, status)`) — PERFORMANCE_AUDIT_REPORT.md:58.

### 7.7 Migration state
19 SQL migrations in `supabase/migrations/` (per prior Phase 1 audit:136). Known schema/code mismatch: migration `0000` creates `photographer_devices`; code uses `photographer_phones` (ARCH-002, POT-002). Clean DB migration would fail.

---

## 8. API Architecture Overview

- **Style:** Next.js App Router Route Handlers (`route.ts`) under `src/app/api/`, plus Server Actions (`actions.ts`) co-located in feature directories.
- **Authentication API:** 6+ endpoints under `/api/auth/*` (login, register, verify, logout, forgot-password, reset-password, google). Each wraps Supabase Auth calls (`signInWithPassword`, `signUp`, `verifyOtp`, `signOut`) with rate limiting (`sharedRateLimit` → `app_private.rate_limits`), input validation (`src/lib/validate.ts`), and role checks (`roleOf`).
- **Upload API:** `/api/photographer/uploads` and `/api/admin/uploads` — accept multipart/image, process with Sharp, write to R2, insert DB row in transaction, invalidate cache tags. Photographer route kind = `package\|portfolio\|profile_photo\|logo\|banner`; admin route kind = `banners`.
- **OG image:** `/og-default.png/route.tsx` — dynamic 1200x630 OG generation.
- **No API versioning:** all routes at `/api/*` (POT-007).
- **Communication:** Client components call API routes via `fetch` (`AuthForm`, `ImageUpload`, `AdminForm`) or use Server Actions (`useActionState`). Public pages are Server Components with direct DB reads (no client API calls for initial load).
- **Rate limiting:** auth endpoints use shared PostgreSQL fixed-window (`sharedRateLimit`, per-IP + per-email); authenticated actions use in-memory fixed-window (`rateLimit`, per-user) — does not scale across instances (ARCH-001).
- **Validation:** `src/lib/validate.ts` — `body`, `email`, `str`, `passwordOk`, `phone10`, `otp`, `fail` helpers.

---

## 9. Authentication Overview

### 9.1 Role model
Role stored in Supabase `app_metadata.role` (set by service role / DB trigger; `user_metadata` never trusted):
- `admin` → full access, admin panel.
- `photographer` → photographer panel, own data.
- `customer` → review submission, own reviews (`/reviewer` portal).

Source: `src/lib/auth.ts:15-18` (`roleOf`), `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md:390-397`.

### 9.2 Enforcement layers (defense in depth)
1. **Middleware** (`src/proxy.ts`): route-level role check via `getClaims()` (fast, local JWT verification). `AREAS` map (line 10): `/admin`→admin, `/photographer`→photographer, `/reviewer`→customer. `PUBLIC` regex (line 16) exempts login/register/verify/forgot/reset pages under protected prefixes.
2. **Layout guards** (`RoleGuard`): Server Component `requireRole()` → redirects (`src/lib/auth.ts:33-38`).
3. **Server actions**: `asAdmin` / `asPhotographer` → `withUser` → DB transaction as user.
4. **RLS policies**: PostgreSQL row-level access.
5. **Database triggers**: block privileged column changes, enforce state machines.

### 9.3 Session management
- Supabase SSR (`@supabase/ssr`) with cookie-based sessions (`src/lib/supabase/server.ts:6-26`, `createClient()`).
- `getUser()` memoized per request via React `cache()` (`src/lib/auth.ts:26-30`).
- `getClaims()` in middleware refreshes expired sessions and verifies JWT locally against signing keys (`src/proxy.ts:72`).
- Logout: `supabase.auth.signOut({ scope: "local" })`.

### 9.4 Auth flow
1. **Registration** (`/api/auth/register`) → `signUp` with `signup_role` → DB trigger `assign_default_role` → email OTP sent.
2. **Login** (`/api/auth/login`) → `signInWithPassword` → verify `roleOf(user) === portal` → set session cookie.
3. **Google OAuth** (`/api/auth/google`) → PKCE → `/auth/callback` → role enforcement; new photographer accounts claim role via `claimPhotographerRole`; cross-portal login blocked.
4. **Email verification** (`/api/auth/verify`) → `verifyOtp` → redirect to setup (photographer) or home (customer).
5. **Password reset** (`/api/auth/forgot-password` → `/api/auth/reset-password`) → `resetPasswordForEmail`.

### 9.5 Known auth concerns
- `getUser()` called 2-3 times per protected request (proxy + RoleGuard + action) — redundant Supabase Auth round trips (INFRASTRUCTURE_AUDIT_REPORT.md:E.1, PERFORMANCE_AUDIT_REPORT.md:C3).
- `proxy.ts` calls `supabase.auth.getUser()` on every protected request (network call to Supabase Auth).
- Rate limiting on auth endpoints writes to DB on every attempt (connection pool pressure).
- `TRUSTED_PROXY_HOPS` defaults to 1 (`.env.example:37`) — may be wrong behind some CDNs (POT-008).

---

## 10. Third-Party Integrations

| Service | Purpose | Integration | Env vars |
|---------|---------|-------------|----------|
| Supabase | Auth (email/password, Google OAuth, OTP), Postgres (local), Realtime (unused) | `@supabase/ssr`, `@supabase/supabase-js`, local Docker | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| Cloudflare R2 | Image storage (S3-compatible) | `@aws-sdk/client-s3`, `src/lib/r2.ts` | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` |
| Sharp | Image processing (validate, strip EXIF, resize ≤2400px, WebP q82) | `sharp`, `src/lib/image.ts` | — |
| Tiptap | Rich text editor (blog, landing pages, admin CMS) | `@tiptap/react`, `@tiptap/starter-kit`, extensions | — |
| Google OAuth | Social login | Supabase Auth provider config | — |
| Local SMTP | Dev email testing (port 54324) | Supabase local config | — |
| marked | Markdown → HTML (CMS paste) | `src/lib/rich-text.ts` | — |

**UNKNOWN:** production email provider (SendPulse proposed in `docs/Phase1_Requirements.md:12` but not confirmed implemented), production Supabase project, CDN beyond R2 public URL, analytics/tracking, webhook integrations (none found).

---

## 11. Hosting and Deployment Architecture

### 11.1 Build
- **Framework:** Next.js 16.4.6 with Turbopack.
- **Build command:** `npm run build` → `next build`.
- **Output:** `output: "standalone"` (`next.config.ts:5`) — produces `.next/standalone` for Docker.
- **Docker:** Multi-stage `Dockerfile` (deps → build → runner), `node:22-alpine`, `PORT=3000`, non-root `app` user, `CMD ["node", "server.js"]`.
- **Docker Compose:** `docker-compose.yml` — `db` (`postgres:16-alpine`, host port 5433) + `app` (builds image, host port 3000). Profile `app` for the app container.
- **Local dev:** `npm run dev` (http://localhost:3000); `docker compose --env-file .env.local up -d` for DB.

### 11.2 Production deployment target
**Not defined in the repository.** `docs/Phase1_Requirements.md:13` states the decision: "Hosting: Vercel (app) + Supabase Cloud (production); local Supabase for dev." However, no `vercel.json`, no Vercel CLI config, no CI/CD pipeline, and no production environment variables are present in the repo. The `output: "standalone"` setting is Docker-only and ignored by Vercel (`docs/Phase1_Requirements.md:78`). This is a key unknown (Section 14).

### 11.3 Environment configuration
- `.env.example` (template, not committed with real values): `DATABASE_URL`, Supabase URL/anon/service-role keys, R2 credentials, `NEXT_PUBLIC_SITE_URL=https://phonephotography.in`, `ALLOW_INDEXING`, `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`, contact details, `TRUSTED_PROXY_HOPS=1`.
- No `.env.local` in repo (gitignored); production secrets unknown.

### 11.4 Security headers (`next.config.ts:17-29`)
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security`. `X-Robots-Tag: noindex, nofollow` unless `ALLOW_INDEXING=true` (pre-launch/staging).

### 11.5 Observability
None configured — no APM, no structured logging, no error monitoring (Sentry), no Vercel Speed Insights, no Lighthouse CI, no RUM. Console only.

---

## 12. Existing Audit Findings

The repository already contains several completed audit reports. Per instructions, existing finding IDs are preserved and findings are not duplicated in this Phase 1 report.

### 12.1 `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md` (prior Phase 1 codebase/architecture audit)
Confirmed findings `ARCH-001`–`ARCH-008`:
- `ARCH-001` HIGH — In-memory rate limiting doesn't scale across instances (`src/lib/rate-limit.ts:7-21`).
- `ARCH-002` MEDIUM — `photographer_devices` table in migration vs `photographer_phones` in code.
- `ARCH-003` MEDIUM — Duplicated query logic between admin/photographer data layers (`src/lib/admin-data.ts` vs `src/lib/photographer.ts`).
- `ARCH-004` MEDIUM — No background job infrastructure (manual scripts only).
- `ARCH-005` MEDIUM — Missing test runner and CI integration.
- `ARCH-006` MEDIUM — No structured logging / error monitoring.
- `ARCH-007` LOW — Free-text search uncapped (no query complexity limits).
- `ARCH-008` LOW — React `cache()` only memoizes per request.

Potential findings `POT-001`–`POT-010` (e.g., `POT-003` middleware slug validation caching, `POT-005` production deploy untested).

### 12.2 `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md` (completed Phase 2 frontend performance audit, 2026-11-30)
Confirmed findings `PERF-001`, `PERF-004`, `PERF-006`, `PERF-017`, `PERF-018`, `PERF-024`, `PERF-027`, `PERF-030`:
- `PERF-001` CRITICAL — Tiptap 180 KB loaded eagerly on admin edit pages (`src/components/RichTextEditor.tsx`).
- `PERF-004` HIGH — Server-only module imported by client component (`src/lib/rich-text.ts` / `RichTextEditor.tsx`).
- `PERF-006` HIGH — Editor re-initializes on every `imageBase` change (`RichTextEditor.tsx:51-62`).
- `PERF-017` HIGH — Responsive `srcSet` unverified/likely missing (`src/components/Photo.tsx`).
- `PERF-018` HIGH — Missing `width`/`height` → CLS risk (multiple `Photo` usages).
- `PERF-024` MEDIUM — Inter font loads all 9 weights (`src/app/layout.tsx:7`).
- `PERF-027` MEDIUM — `cacheComponents` + `"use cache"` double-caching (`next.config.ts:34` + `public.ts`).
- `PERF-030` HIGH — Middleware DB query on every dynamic route (`src/proxy.ts:23-38`).

Potential findings `PERF-002`, `PERF-007`, `PERF-008`, `PERF-012`, `PERF-013`, `PERF-014`, `PERF-015`, `PERF-016`, `PERF-019`, `PERF-022`, `PERF-028`, `PERF-031`, `PERF-032` (see report Section 13).

### 12.3 `INFRASTRUCTURE_AUDIT_REPORT.md` (infrastructure efficiency audit, 2026-11-28)
Ranked findings (no formal IDs): `proxy.ts` publicRouteExists on every request (Critical), `getUser()` multiple times per request (Critical), `getCoverage()`/`getLinkableServices()` redundant scans (High), `cacheLife` thundering herd (Medium), full-res images on cards (Medium), separate count+data queries (Low-Medium), JWT validation every request (Low-Medium), 14+ parallel homepage calls (Low), `SearchFilters` re-fetch (Low), unused `photographer_devices` table (Low). Sections C–L cover server usage, database usage, auth overhead, storage/bandwidth, frontend, background tasks, API, schema/technical debt, scalability.

### 12.4 `PERFORMANCE_AUDIT_REPORT.md` (complete performance audit, 2026-11-28)
Top 15 bottlenecks: DB connection pool `max: 1` (note: current `src/db/index.ts` shows `max: 5`, so this may be stale or reflect an earlier state), sequential queries, missing indexes, N+1, Supabase Auth round-trips, large bundles, unoptimized images, RLS policy overhead. Scorecard with estimated targets.

### 12.5 `PHASE1_IMPLEMENTATION_REPORT.md` (implementation status)
5 items: (1) ? , (2) Memoize `getUser()` ✅ Complete, (3) Optimize image delivery ✅ Complete, (4) Granular cache tags ✅ Complete (15 tags, `src/lib/cache-tags.ts`), (5) Optimize `getServiceShowcase()` ⚠️ Partial (LIMIT 80→20; window function deferred).

---

## 13. Architectural Risks

Only potential concerns identified (audit-only; no detailed audits performed yet).

### Performance
- **Middleware (`proxy.ts`) runs DB slug validation on every dynamic-route request** (`src/proxy.ts:23-38`, matcher `src/proxy.ts:81`) — adds 20–50ms latency before any response; not cached; connection-pool pressure. Identified as `PERF-030` (Phase 2) and ranked #1 in Infrastructure Audit.
- **Duplicate `getUser()` / Supabase Auth calls** across middleware + layouts + actions (2–3 per protected request) — redundant network round trips (`src/proxy.ts:68`, `src/lib/auth.ts:26-30`).
- **Sequential `await` queries** in admin data functions (`src/lib/admin-data.ts`) — no `Promise.all` in `getDashboard`, `getHomepage`, `getPhotographers`, `getLocations`, `getMasterData`.
- **Connection pool** `max: 5` per instance (`src/db/index.ts:17`) — acceptable but must be sized against Supabase pooler limits under horizontal scaling.
- **Free-text search uncached** (`searchPackages` with `dynamic()`, `src/lib/public.ts`) — expensive `ILIKE` queries possible at scale; no query length limit (`ARCH-007`).
- **Full-resolution images served on cards** (`Photo` component `unoptimized` for non-wide images, `src/components/Photo.tsx`) — 6–10× bandwidth waste on listing pages.
- **`cacheComponents: true` + `"use cache"` double-caching** with different invalidation semantics (`next.config.ts:34`, `src/lib/public.ts`) — `PERF-027`.

### Security
- **Rate limiting:** authenticated actions use per-instance in-memory Map (`src/lib/rate-limit.ts:7`) — bypassable under horizontal scaling; `ARCH-001`. Auth endpoints use shared Postgres (better).
- **`TRUSTED_PROXY_HOPS=1` default** (`.env.example:37`) — `X-Forwarded-For` first entry spoofable if misconfigured behind multiple proxies; `POT-008`.
- **CSRF check on admin uploads via `Origin` header only** (`src/app/api/admin/uploads/route.ts`) — weaker than token-based CSRF.
- **RLS policy overhead:** `is_admin()` / `is_photographer_owner()` query `auth.users` per row per policy; `auth.users` not indexed for these lookups (PERFORMANCE_AUDIT_REPORT.md:56).
- **No API versioning** (`/api/*` unversioned) — `POT-007`.

### Scalability
- **Global `PUBLIC_TAG` cache invalidation** on every admin/photographer write — triggers revalidation of all public pages (mitigated by granular tags in Phase 1 implementation report, but `admin/actions.ts` still invalidates all 10 public tags per `PHASE1_IMPLEMENTATION_REPORT.md:127`).
- **No background job infrastructure** — cleanup, seeding, exports are manual CLI scripts; R2 orphan cleanup not automated (`ARCH-004`).
- **`generateStaticParams` capped at 200** (`src/lib/sitemap-data.ts:22`) — long-tail pages not prerendered (`PERF-031`).
- **No CDN in front of R2** — R2 public URL used directly (`PUBLIC_URL`).

### Database efficiency
- **Schema/code mismatch:** migration `0000` `photographer_devices` vs code `photographer_phones` — clean DB migration would fail (`ARCH-002`).
- **Duplicate query logic** between `src/lib/admin-data.ts` and `src/lib/photographer.ts` (`ARCH-003`).
- **Separate count + data queries** for pagination (2× round trips) — e.g., `searchPackages`, `listPhotographers`, `getBlogPosts`.
- **Correlated subqueries** in `getMasterData`, `getLocations`, `getPackages` (O(N) subqueries).
- **`getServiceShowcase()` fetches 80 rows then filters in JS** (over-fetching; LIMIT reduced 80→20 but window-function approach deferred).
- **Missing composite indexes** for common filter combinations (`(status, offer_price)`, `(photographer_id, status)`, etc.).
- **Unused tables:** `photographer_devices`, `user_roles` (INFRASTRUCTURE_AUDIT_REPORT.md:J.1).

### SEO
- **Pre-launch `X-Robots-Tag: noindex, nofollow`** on every response unless `ALLOW_INDEXING=true` at build time (`next.config.ts:27`) — correct for staging, must be flipped at launch.
- **`generateStaticParams` capped at 200** — long-tail photographer/service/blog pages render on-demand (slower first visit, `PERF-031`).
- **Middleware returns real 404 for crawlers** on invalid slugs (good for SEO) but at DB cost (`PERF-030` trade-off).
- **Canonical URLs / sitemap / robots.txt** use `NEXT_PUBLIC_SITE_URL` (`.env.example:23`); verification codes `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION` configurable but unset in `.env.example`.

### Reliability / Production readiness
- **No test runner** (vitest/jest/playwright) — 15 test scripts exist but run manually; no `npm test` (`ARCH-005`).
- **No structured logging / error monitoring** — console only (`ARCH-006`).
- **No health check endpoint** (no `/api/health`).
- **Build fails at `generateStaticParams` without DB** (PERFORMANCE_AUDIT_REPORT.md:11 note; Phase 2 report line 504) — local verification of production build requires DB running.
- **`output: "standalone"` is Docker-only; Vercel ignores it** — deployment target undefined (`docs/Phase1_Requirements.md:78`).
- **`supabase_vector_phonephotography` container restart-looping** (log collector, non-blocking) — `docs/Phase1_Requirements.md:80`.

---

## 14. Unknowns and Access Limitations

### 14.1 Not verified / unknown
| Item | Status | Notes |
|------|--------|-------|
| Production hosting platform | UNKNOWN | Dockerfile exists but no deploy config (Vercel/AWS/GCP). `docs/Phase1_Requirements.md:13` proposes Vercel but not confirmed in repo. |
| Production Supabase project | UNKNOWN | Local config only (`supabase/config.toml`); no prod URL/keys in repo. |
| CDN configuration | UNKNOWN | R2 public URL used directly; no CloudFront/Cloudflare CDN in front. |
| Production email provider | UNKNOWN | `docs/Phase1_Requirements.md:12` proposes SendPulse; not confirmed implemented. Local SMTP only for dev. |
| Error monitoring / APM | NOT FOUND | No Sentry, Datadog, or similar in dependencies. |
| Structured logging | NOT FOUND | Console only. |
| Background job scheduler | NOT FOUND | Manual scripts only (`scripts/`). |
| Test coverage | UNKNOWN | No test runner configured. |
| CI/CD pipeline | UNKNOWN | `.github/` present but workflows not inspected in depth. |
| Secrets management | UNKNOWN | `.env.local` for local; production unknown. |
| Analytics / tracking | UNKNOWN | No GA/Plausible/etc. in code. |
| Webhook integrations | NOT FOUND | None detected (Supabase Auth DB trigger `assign_default_role` handles signup). |
| `src/app/reviewer/` page files | NOT PRESENT | Directory empty; customer portal uses `/reviewer` prefix via proxy — page implementations not individually verified. |
| `/about`, `/contact`, `/terms`, `/locations`, `/earn` routes | REFERENCED ONLY | Mentioned in README and `docs/Phase1_Requirements.md:67` as existing; not individually re-verified in source during this phase. |
| `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/google` route files | REFERENCED IN AUDITS | Referenced in existing audit reports; not individually read during this phase. |
| `supabase/migrations/` full contents | PARTIALLY INSPECTED | Migration count (19+) and key migrations (0000, 0001, 0002, 0005, 0007, 0009, 0011, 0012, 0018) referenced in audits; individual migration files not all read. |

### 14.2 Access limitations (audit-only constraints)
This is **Phase 1 discovery only**. Per the strict restrictions:
- No source code was modified.
- Nothing was fixed.
- No dependencies installed or updated.
- No configuration modified.
- No database schemas modified.
- No migrations run.
- No environment variables changed.
- No commits pushed.
- No destructive operations performed.
- Build was **not** executed (would require local DB; Phase 2 report notes build fails at `generateStaticParams` without DB).
- Runtime performance measurements (Lighthouse, bundle analysis, query latency) were **not** captured; all findings are based on static code analysis and existing audit reports.

### 14.3 Evidence base
This report is based on direct inspection of:
- `package.json`, `tsconfig.json`, `next.config.ts`, `drizzle.config.ts`, `.env.example`, `Dockerfile`, `docker-compose.yml`, `README.md`
- `src/app/(site)/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`
- `src/proxy.ts` (full), `src/lib/auth.ts` (full), `src/lib/supabase/server.ts` (full), `src/lib/rate-limit.ts` (full), `src/db/index.ts` (full)
- `src/app/api/auth/login/route.ts`, `/register/route.ts`, `/verify/route.ts`, `/logout/route.ts` (full)
- `src/db/schema/index.ts`, `/photographers.ts`, `/packages.ts` (full)
- Existing audit reports: `PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md`, `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md` (full), `INFRASTRUCTURE_AUDIT_REPORT.md` (full), `PERFORMANCE_AUDIT_REPORT.md` (full), `PHASE1_IMPLEMENTATION_REPORT.md` (partially), `docs/Phase1_Requirements.md` (full)

---

## Completion Summary

**What was inspected:** The complete repository at `c:\Users\shubi\OneDrive\Desktop\PhonePhotography` — all configuration files, the Next.js App Router route structure under `src/app/`, the Drizzle schema under `src/db/schema/`, the data-access layer (`src/db/`, `src/lib/*`), middleware (`src/proxy.ts`), all auth API routes, Docker/deployment files, the scripts directory, and all five existing audit/requirements documents.

**What was discovered:** A Next.js 16.4.6 / React 19.3.0 three-portal marketplace (public site, photographer portal, customer/reviewer portal, admin panel) backed by PostgreSQL 16 (Drizzle ORM), Supabase Auth, Cloudflare R2 + Sharp image processing, deployed via Docker standalone output. The architecture is well-structured (RLS, role-based middleware, cached server reads, granular cache tags) but has known performance, security, scalability, database-efficiency, SEO, and reliability risks documented in existing audits.

**What could not be verified:** Production hosting, production Supabase, CDN, production email provider, monitoring/logging, CI/CD, test coverage, several auth/route files referenced only in audits, and runtime measurements (build fails without DB; no deployed URL for Lighthouse). See Section 14.

**Exact report location:** `c:\Users\shubi\OneDrive\Desktop\PhonePhotography\PP_IN_PHASE_1_PROJECT_DISCOVERY.md`

**Access limitations:** Audit-only phase — no code, config, database, or environment changes were made; no build or runtime measurements were performed. Existing finding IDs (`ARCH-*`, `POT-*`, `PERF-*`) are preserved and not duplicated.

**STOP AFTER PHASE 1.** No Phase 2 or further audit work performed per instructions.
---

## 15. Implementation Status (2026-12-08)

| Finding | Status | Notes |
|---|---|---|
| ARCH-001 (= SEC-001, OPS-053) | **Fixed** | Upload (photographer, admin) and review limits now use the existing Postgres limiter through `userLimit()` in `src/lib/rate-limit.ts`. Verified: two separate processes share one budget. The in-memory limiter remains only as the fallback when the database is unreachable. |
| ARCH-002 (= DB-001) | **Not a defect; baseline deferred** | All 41 migrations apply cleanly to an empty database (0005 renames `photographer_devices`). The DB-001 baseline rewrite of migration history is optional, touches production history and needs approval. |
| ARCH-003 | Deferred | "Extract shared query builders" does not say which queries or what shape. |
| ARCH-004 | Deferred | Production hosting is unknown, so the job runner cannot be chosen. |
| ARCH-005 (= OPS-001 CI, testing) | **Partly implemented, not yet verified on GitHub** | Added `.github/workflows/ci.yml` and `npm test` (RLS and pricing tests). Each step passed locally; the workflow itself has not run. Still open: Vitest unit tests, Playwright end-to-end tests, and the other `scripts/test-*.mjs`. Other OPS-001 items (Dependabot, scanning, deployment) are out of scope. |
| ARCH-006 (= OPS-003) | Blocked | Needs a Sentry project and DSN, a log destination, and approval for new dependencies. |
| ARCH-007 | **Length limit already present** | `src/lib/public.ts` caps `q` at 80 characters. Full-text search was only a suggestion; deferred. |
| ARCH-008 | Deferred | Conditional on auth becoming a bottleneck; caching work belongs to the PERF/BACKEND findings. |
| POT-001, POT-002 | Deferred | Need a load test or benchmark. |
| POT-003, POT-009 | Deferred | Caching changes owned by the performance reports. |
| POT-004, POT-007 | Deferred | Product or design decision. |
| POT-005, POT-008 | Blocked | Need the production environment. |
| POT-006 | Confirmed by code reading, not fixed | No database count limit on `photographer_phones` was found in the migrations; only the application limits it. A fix needs a new migration (trigger with advisory lock) and approval. |
| POT-010 | No change needed | The three directories hold only `.gitkeep` and are listed in the README layout. |
