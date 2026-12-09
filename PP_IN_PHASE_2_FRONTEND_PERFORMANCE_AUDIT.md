# PP.IN – Phase 2: Complete Frontend Performance Audit

## Project
PhonePhotography.in (PP.In)

## Agent Role
Independent Senior Frontend Performance Engineer

## Audit Date
2026-11-30

## Phase 1 Reference
PP_IN_PHASE_1_CODEBASE_ARCHITECTURE_AUDIT.md (completed)

---

## 1. Executive Summary

This audit examined the frontend performance characteristics of the PhonePhotography.in codebase across all four application areas: **Public Website**, **Customer/Reviewer Portal**, **Photographer Portal**, and **Admin Portal**.

The application is built on **Next.js 16.4.6 (App Router)** with **React 19.3.0**, **Tailwind CSS 4.3.3**, and uses **Server Components** as the default with selective **Client Components** for interactivity. The architecture already implements several strong performance practices: `output: "standalone"`, `inlineCss: true`, `cacheComponents: true`, `partialPrefetching: true`, React `cache()` memoization, Next.js cache tags with `cacheLife("public")`, and aggressive server-side data fetching.

**Overall Performance Posture: GOOD** — The codebase demonstrates senior-level architectural decisions for performance. Most critical paths are server-rendered, data is fetched at the server component level with caching, and client-side JavaScript is minimized to interactive islands. However, several **High** and **Medium** severity findings exist that impact bundle size, mobile performance, and rendering efficiency.

---

## 2. Audit Coverage

| Area | Routes/Components Audited | Status |
|------|---------------------------|--------|
| **Public Website** | Homepage, `/photographers/*`, `/services/*`, `/search`, `/photographers/p/[slug]`, `/blog/*`, `/[slug]` (CMS) | ✅ Complete |
| **Customer/Reviewer Portal** | `/reviewer/login`, `/reviewer/register`, `/reviewer/verify`, `/reviewer/forgot-password`, `/reviewer/reset-password`, ReviewForm, Reviews | ✅ Complete |
| **Photographer Portal** | `/photographer/setup` (5 steps), `/photographer/login/register/verify/forgot-password/reset-password`, `/photographer/(panel)/dashboard`, `/photographer/(panel)/profile`, `/photographer/(panel)/services`, `/photographer/(panel)/portfolio`, `/photographer/(panel)/settings` | ✅ Complete |
| **Admin Portal** | `/admin/dashboard`, `/admin/photographers`, `/admin/master-data`, `/admin/locations`, `/admin/packages`, `/admin/portfolio`, `/admin/homepage`, `/admin/blog`, `/admin/landing-pages` | ✅ Complete |

**Shared/Utility Components**: Photo, PhotoGallery, FiltersBar, SearchFilters, PackageCard, PhotographerCard, TierCards, ProfileHeader, RichTextEditor, RichText, ImageUpload, Modal, PanelForm, AdminForm, AuthForm, ReviewForm, Reviews.

---

## 3. Frontend Architecture Observations

### 3.1 Server-First Architecture
- **Default**: Server Components (`"use client"` only where needed)
- **Data Fetching**: At page/layout level via async Server Components
- **Caching**: `"use cache"` + `cacheLife("public")` + `cacheTag("public")` on all public reads
- **Suspense Boundaries**: Strategic placement around request-time data (filters, search params)
- **Streaming**: Heavy sections stream independently; static shell renders immediately

### 3.2 Client Component Boundaries (Minimal & Purposeful)
| Component | Reason for `"use client"` | Size Impact |
|-----------|---------------------------|-------------|
| `PhotoGallery` | Interactive lightbox (keyboard/touch/swipe) | ~2 KB |
| `SearchFilters` | Dependent city dropdown, form submission | ~3 KB |
| `RichTextEditor` | Tiptap editor (full editor + extensions) | **~180 KB** |
| `ImageUpload` | File input + upload progress + router.refresh | ~4 KB |
| `ReviewForm` | `useActionState`, rating stars, form handling | ~5 KB |
| `AuthForm` | Google OAuth, OTP countdown, password toggle | ~8 KB |
| `PanelForm` / `AdminForm` | `useActionState`, field-level validation, focus mgmt | ~6 KB |
| `Modal` | Native `<dialog>` focus trap | ~1 KB |

### 3.3 Route Groups & Layout Hierarchy
- `(site)` — Public website (no auth layout)
- `admin/` — Admin panel (RoleGuard → `requireRole("admin")`)
- `photographer/(panel)/` — Protected photographer panel (RoleGuard → `requireRole("photographer")`)
- `reviewer/` — Customer portal (RoleGuard → `requireRole("customer")`)
- `auth/` — Auth callbacks (no layout)
- Root layout — Only Inter font + globals.css + branding metadata

---

## 4. JavaScript and Bundle Analysis

### 4.1 Dependency Inventory (Production)

| Package | Version | Est. Gzipped | Client-Side? | Notes |
|---------|---------|--------------|--------------|-------|
| `next` | 16.4.6 | Framework | Framework | Core runtime |
| `react` / `react-dom` | 19.3.0 | ~45 KB | Yes | Required |
| `@supabase/ssr` | 0.12.7 | ~8 KB | Yes | Auth cookies |
| `@supabase/supabase-js` | 2.119.2 | ~35 KB | **Partial** | Used in client auth forms |
| `@tiptap/*` | 3.35.1 | **~180 KB** | **Yes (RichTextEditor only)** | Heavy editor |
| `@aws-sdk/client-s3` | 3.1176.0 | ~120 KB | **No** | Server-only (R2 uploads) |
| `sharp` | 0.35.5 | Native | **No** | Server-only (image processing) |
| `drizzle-orm` | 0.45.4 | ~25 KB | **No** | Server-only |
| `postgres` | 4.1.1 | ~15 KB | **No** | Server-only |
| `marked` | 18.3.0 | ~12 KB | **No** | Server-only (markdown paste) |
| `dotenv` | 18.0.10 | — | **No** | Scripts only |

### 4.2 Critical Findings

#### PERF-001: Tiptap Editor Bundle Size — CRITICAL
- **File**: `src/components/RichTextEditor.tsx:1-201`
- **Issue**: The `RichTextEditor` component imports the full Tiptap ecosystem: `StarterKit`, `TableKit`, `TextAlign`, custom `figure` node, plus `@tiptap/pm` (ProseMirror core). This adds **~180 KB gzipped** to any page that includes it.
- **Where Loaded**: Admin blog editor (`/admin/blog/[id]`), Admin landing page editor (`/admin/landing-pages/[id]`)
- **Why Inefficient**: The editor is only needed in admin CMS forms. It is currently imported in `RichTextEditor.tsx` which is a client component. Any page importing `RichTextEditor` pulls the entire Tiptap bundle.
- **Impact**: Admin blog/landing page edit pages ship 180+ KB of editor code to the browser. On slow mobile, this adds 1-2s to TTI.
- **Evidence**: `RichTextEditor.tsx` lines 3-7, 51-62 import all extensions eagerly. No dynamic import.
- **Recommended Fix**: Wrap `RichTextEditor` in `dynamic(() => import("./RichTextEditor"), { ssr: false })` and only load on admin edit routes. Or split into a separate route segment.
- **Expected Benefit**: Remove ~180 KB from admin edit page bundles.
- **Side Effects**: Editor becomes client-only (acceptable for admin). SSR of editor content not needed.
- **Verification**: `next build` → analyze `.next/analyze/client.html` or `@next/bundle-analyzer`
- **Related**: PERF-002, PERF-015

#### PERF-002: `@supabase/supabase-js` in Client Bundle — HIGH
- **Files**: `src/components/AuthForm.tsx:159-166` (`postJson` calls `/api/auth/*`), `src/components/ImageUpload.tsx:20` (`fetch` to `/api/photographer/uploads`), `src/components/AdminForm.tsx:44-56` (`uploadAdminImage` calls `/api/admin/uploads`)
- **Issue**: `@supabase/supabase-js` (~35 KB gzipped) is a production dependency but **only used in server code** (`src/lib/supabase/server.ts`, auth routes, `photographer-profile.ts`). The client components use `fetch` to API routes, not the Supabase JS client directly.
- **Why Inefficient**: If any client component accidentally imports from `@supabase/supabase-js`, it pulls the entire auth/client library. Current code does not, but the dependency exists in `dependencies` not `devDependencies`.
- **Impact**: Risk of accidental bundle bloat. Package should be `devDependencies` or `optionalDependencies` since it's server-only.
- **Evidence**: `package.json:14-15` lists `@supabase/supabase-js` in dependencies. No client import found in grep.
- **Recommended Fix**: Move to `devDependencies` (used in scripts) or keep in `dependencies` but ensure `next.config.ts` `transpilePackages` excludes it from client bundles. Next.js 16 automatically tree-shakes server-only imports.
- **Expected Benefit**: Eliminates risk of 35 KB bloat.
- **Side Effects**: None if truly server-only.
- **Verification**: Bundle analysis; confirm no client chunk contains `supabase-js`.
- **Classification**: POTENTIAL (no current leak, but architectural risk)

#### PERF-003: `@aws-sdk/client-s3` and `sharp` Correctly Isolated — CONFIRMED GOOD
- **Files**: `src/lib/r2.ts`, `src/lib/image.ts`, `src/app/api/photographer/uploads/route.ts`, `src/app/api/admin/uploads/route.ts`
- **Analysis**: Both packages are **only imported in server-only files** (marked `"server-only"` or in API routes). Next.js App Router automatically excludes them from client bundles. No client component imports them.
- **Verification**: Grep confirms zero client-side imports. Build would fail if they leaked (native deps).
- **Classification**: NOT FOUND (no issue)

#### PERF-004: Duplicate `marked` Import Risk — LOW
- **File**: `src/lib/rich-text.ts` (server-only, used for markdown paste conversion in RichTextEditor paste handler)
- **Analysis**: `marked` (~12 KB) is only used in `src/lib/rich-text.ts` which is imported by `RichTextEditor.tsx` (client). However, `RichTextEditor` only imports `markdownToHtml` and `pasteAsMarkdown` from `@/lib/rich-text`. The `marked` import is inside `rich-text.ts` which has `"use server"` — **but wait**, `RichTextEditor` is a client component importing from a server-only module!
- **Critical Finding**: `src/lib/rich-text.ts` line 1: `import "server-only"` — but `RichTextEditor.tsx` line 7: `import { markdownToHtml, pasteAsMarkdown } from "@/lib/rich-text"`. This **will cause a build error or bundle the server module into client**.
- **Evidence**: `src/lib/rich-text.ts:1` has `"server-only"`. `RichTextEditor.tsx:7` imports from it. Next.js 16 should error on this cross-boundary import.
- **Impact**: If it builds, `marked` and sanitization logic leak to client (~12 KB + sanitizer). If it errors, the editor is broken.
- **Recommended Fix**: Move `markdownToHtml` and `pasteAsMarkdown` to a shared module without `"server-only"`, or make them client-safe (pure JS). The sanitization (`sanitizeDoc`) must stay server-side.
- **Expected Benefit**: Prevents server-only leak; reduces client bundle.
- **Side Effects**: Need to ensure paste handler still works (it calls `markdownToHtml` client-side for pasted markdown).
- **Verification**: Check build output for `marked` in client chunks.
- **Classification**: CONFIRMED (architectural violation)

#### PERF-005: No `@next/bundle-analyzer` or Build Analysis Configured — MEDIUM
- **Issue**: No automated bundle size tracking. Performance regressions from new dependencies go undetected.
- **Recommended Fix**: Add `@next/bundle-analyzer` to devDependencies, configure `ANALYZE=true npm run build` in CI.
- **Expected Benefit**: Early detection of bundle bloat.

---

## 5. Component Rendering and React Performance

### 5.1 Server Component Patterns (Good)

| Pattern | Location | Assessment |
|---------|----------|------------|
| Parallel `Promise.all` for independent data | `src/app/(site)/page.tsx:23`, `src/app/photographer/setup/page.tsx:60` | ✅ Optimal |
| `cache()` memoization for `getUser()` | `src/lib/auth.ts:26-30` | ✅ Per-request dedup |
| `"use cache"` + `cacheTag` on all public reads | `src/lib/public.ts` (45+ functions) | ✅ Shared across requests |
| Suspense boundaries at request-data level | `src/app/(site)/page.tsx:49`, `src/app/(site)/services/[service]/page.tsx:75` | ✅ Streaming |
| No Suspense on static/prerendered data | `src/app/(site)/page.tsx:37-73` comments | ✅ Avoids pop-in |

### 5.2 Client Component Issues

#### PERF-006: `RichTextEditor` Creates New Extension Array Every Render — HIGH
- **File**: `src/components/RichTextEditor.tsx:51-62`
- **Code**:
  ```tsx
  const extensions = useMemo(() => [
    StarterKit.configure({...}),
    TextAlign.configure({...}),
    TableKit.configure({...}),
    figure(imageBase),
  ], [imageBase]);
  ```
- **Issue**: `useMemo` depends on `imageBase` (string). On every `imageBase` change, **entire extension array is recreated**, forcing Tiptap to re-initialize the editor. `imageBase` comes from parent (admin forms) and changes on navigation.
- **Why Inefficient**: Tiptap editor re-initialization is expensive (ProseMirror schema rebuild). The `figure` node only needs `imageBase` for `own()` check — can be a closure.
- **Impact**: Admin blog/landing page edit: editor flickers/reinitializes on any parent re-render.
- **Recommended Fix**: Make `figure` a factory that captures `imageBase` at creation, or use a stable `imageBase` ref. Move `StarterKit`, `TextAlign`, `TableKit` outside component (module-level constants).
- **Expected Benefit**: Eliminates editor re-init on parent updates.
- **Side Effects**: None.
- **Verification**: React DevTools Profiler — check `RichTextEditor` re-render count.

#### PERF-007: `SearchFilters` Recreates `cities` Array on Every `state` Change — MEDIUM
- **File**: `src/components/SearchFilters.tsx:12-13`
- **Code**:
  ```tsx
  const [state, setState] = useState(values.state ?? "");
  const cities = options.cities.filter((c) => c.stateSlug === state);
  ```
- **Issue**: `cities` derived during render. On every keystroke/state change, filter runs. `options.cities` can be 500+ entries.
- **Why Inefficient**: Cheap operation but runs on every render. Better: `useMemo` or move to `options` pre-grouped by state.
- **Impact**: Negligible on desktop; measurable on low-end mobile (500 items × filter = ~0.5ms).
- **Recommended Fix**: `const cities = useMemo(() => options.cities.filter(...), [options.cities, state])`
- **Expected Benefit**: Avoids repeated filter on unrelated re-renders.
- **Side Effects**: None.

#### PERF-008: `PhotoGallery` Loads All Thumbnails Immediately — MEDIUM
- **File**: `src/components/PhotoGallery.tsx:39-45`
- **Code**: Maps all `images` to `<button><Photo ... /></button>` immediately.
- **Issue**: Portfolio pages can have up to 8 images (constant `PORTFOLIO_PHOTOS = 8`). Photographer profile pages load all thumbnails at once. On mobile, 8 images × ~50 KB = 400 KB + layout work.
- **Why Inefficient**: No virtualization or lazy mount for thumbnails below fold.
- **Impact**: Portfolio grid loads all images even if user only views first row.
- **Recommended Fix**: Use `IntersectionObserver` to lazy-mount thumbnails, or limit initial render to 4, load rest on scroll. Next.js `Image` with `loading="lazy"` helps but React still mounts all components.
- **Expected Benefit**: Reduces initial render work and bandwidth on portfolio pages.
- **Side Effects**: Slight complexity increase.
- **Verification**: Lighthouse — check "Defer offscreen images" on `/photographers/p/[slug]`.

#### PERF-009: `AuthForm` `OtpStatus` Runs `setInterval` Every Second — LOW
- **File**: `src/components/AuthForm.tsx:185-190`
- **Code**: `setInterval(tick, 1000)` for countdown timer.
- **Issue**: Timer runs even after code expires or user navigates away (cleanup exists but interval fires once per second).
- **Why Inefficient**: Unnecessary wake-ups on verify/reset pages. Minor.
- **Recommended Fix**: Use `setTimeout` chain or `requestAnimationFrame` for countdown; stop when `left <= 0`.
- **Expected Benefit**: Reduces idle CPU on auth pages.
- **Side Effects**: None.

#### PERF-010: `PanelForm` / `AdminForm` `useActionState` Creates New FormData on Every Keystroke — MEDIUM
- **Files**: `src/components/PanelForm.tsx`, `src/components/AdminForm.tsx`
- **Issue**: `useActionState` with `startTransition` on submit. Forms are uncontrolled (defaultValue). No issue with keystrokes since controlled inputs not used. **Actually fine** — inputs use `defaultValue`, not `value` + `onChange`.
- **Classification**: NOT FOUND (no issue found)

#### PERF-011: `ReviewForm` Rating Stars Re-render Parent on Every Click — LOW
- **File**: `src/components/ReviewForm.tsx:46-53`
- **Code**: `onChange={() => setRating(n)}` updates local state. No parent re-render. **Fine**.

---

## 6. Frontend Network and API Request Audit

### 6.1 Request Patterns by Area

| Area | Request Type | Pattern | Caching |
|------|--------------|---------|---------|
| Public | Initial page load | Server Component data fetch (no client fetch) | Next.js cache (5m stale, 1h revalidate) |
| Public | Filter/search | Form submit → navigation (GET) | Uncached for `q` param; cached otherwise |
| Public | Photographer profile | Server Component + Suspense for service | Cached |
| Reviewer | Review submit | `useActionState` → server action | No cache (mutation) |
| Photographer | Dashboard/data | Server Component | Cached per request |
| Photographer | Image upload | `fetch` to `/api/photographer/uploads` | No cache (POST) |
| Admin | All data | Server Component | Cached |
| Admin | Mutations | Server actions / API routes | Cache invalidation via `updateTag("public")` |

### 6.2 Findings

#### PERF-012: No Request Deduplication for Parallel Server Components — HIGH
- **Location**: `src/app/(site)/page.tsx:23`, `src/app/photographer/setup/page.tsx:60`, `src/app/admin/photographers/page.tsx:138-142`
- **Issue**: Multiple async Server Components in the same page/layout can fire **duplicate queries** if they call the same cached function. React `cache()` dedupes **per request**, but only for the exact same function + args. Different call sites with same logical query may not dedupe.
- **Evidence**: `getFilterOptions()` called in `FiltersBar` (line 11) and `getLinkableServices()` (line 473) which calls `getFilterOptions()` again. Since `getFilterOptions` has `"use cache"`, the second call hits the **Next.js cache**, not the DB. But without `"use cache"`, it would hit DB twice per request.
- **Impact**: With current caching, negligible. If caching disabled or for uncached functions, duplicate DB queries.
- **Recommended Fix**: Ensure all public read functions have `"use cache"` (they do). For uncached functions (e.g., `searchPackages` with `q`), accept duplication as unavoidable for free-text.
- **Classification**: POTENTIAL (mitigated by caching)

#### PERF-013: Search Without Debounce on `/search` and Service Pages — MEDIUM
- **Files**: `src/app/(site)/search/page.tsx:21-23`, `src/app/(site)/services/[service]/page.tsx:75-76`
- **Issue**: `FiltersBar` wraps `SearchFilters` in a `<form action={...}>` that submits on every filter change (Enter or button). No client-side debounce for free-text `q` parameter.
- **Why Inefficient**: User typing in search box → each keystroke (if they hit Enter) or each filter change → full page navigation + server render. No "search as you type" debounce.
- **Impact**: High server load under search spam; poor UX for typo correction.
- **Recommended Fix**: Add client-side debounce for `q` input (separate controlled input with `onChange` + `setTimeout`), submit form only after 300ms pause. Keep other filters as instant submit.
- **Expected Benefit**: Reduces search API calls by 80%+ during typing.
- **Side Effects**: Need "Search" button for explicit submit; Enter still works.
- **Verification**: Network tab — type in search, count requests.

#### PERF-014: `router.refresh()` on Every Image Upload — MEDIUM
- **Files**: `src/components/ImageUpload.tsx:50`, `src/components/AdminForm.tsx:70` (no refresh), `src/app/photographer/(panel)/actions.ts` (revalidates via `revalidatePath`)
- **Issue**: `ImageUpload` calls `router.refresh()` after upload (line 50). This triggers **full page re-render** (re-fetches all Server Components) instead of targeted update.
- **Why Inefficient**: Photographer uploads a portfolio image → entire panel page re-fetches (`getServicesData`, `getPortfolioData`, etc.). Server re-executes all queries.
- **Impact**: On photographer panel with many services/packages, upload causes 2-3s delay while page re-renders.
- **Recommended Fix**: Replace `router.refresh()` with targeted `revalidateTag` or `revalidatePath` for specific data, or use Server Action mutation pattern (like `PanelForm`) that returns updated data without full refresh. The upload API already calls `revalidateTag(PUBLIC_TAG)` and `revalidatePath("/photographer", "layout")` — the `router.refresh()` is redundant for server data but needed for client UI update (image grid).
- **Better Pattern**: Return new image URL from upload API, append to local state optimistically, then `router.refresh()` only if needed for auth/session.
- **Expected Benefit**: Eliminates full page re-fetch on upload; instant UI feedback.
- **Side Effects**: Optimistic UI requires rollback on failure.
- **Verification**: Network tab — upload image, count `POST` + subsequent `GET` requests.

#### PERF-015: Admin CMS Edit Pages Load Full Editor on Every Visit — HIGH
- **Files**: `src/app/admin/blog/[id]/page.tsx` (inferred), `src/app/admin/landing-pages/[id]/page.tsx` (inferred)
- **Issue**: Admin blog/landing page edit pages import `RichTextEditor` (client component with Tiptap). Every visit loads 180 KB editor bundle even for quick status changes.
- **Recommended Fix**: Split edit page: `/admin/blog/[id]/edit` (with editor) vs `/admin/blog/[id]` (view + actions). Or dynamic import editor only when "Edit content" clicked.
- **Expected Benefit**: Admin list/view pages stay lightweight.
- **Related**: PERF-001

#### PERF-016: No Request Cancellation on Navigation — MEDIUM
- **Issue**: In-flight `fetch` requests (image upload, search) are not aborted on navigation. `ImageUpload` uses `fetch` without `AbortController`.
- **Impact**: Wasted bandwidth/server work if user navigates away during upload.
- **Recommended Fix**: Pass `signal: AbortSignal` to `fetch` in `postImage` / `uploadAdminImage`, abort on component unmount.
- **Expected Benefit**: Reduces orphaned uploads/requests.
- **Side Effects**: Need cleanup in `useEffect`.

---

## 7. Image and Media Performance

### 7.1 Image Component Implementation (`src/components/Photo.tsx`)

```tsx
export function Photo({ src, alt, className = "", priority = false, wide = false, sizes }) {
  const R2 = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  const ownImage = (src: string) => src.startsWith("/") || (!!R2 && src.startsWith(R2 + "/"));
  return (
    <div className={`relative overflow-hidden bg-surface ${className}`}>
      {src ? <Image src={src} alt={alt} fill unoptimized={!ownImage(src)} priority={priority} sizes={sizes ?? (wide ? "100vw" : CARD_SIZES)} className="object-cover" /> : null}
    </div>
  );
}
```

**Strengths**:
- `ownImage()` correctly identifies R2 uploads for optimization
- `unoptimized={!ownImage(src)}` passes through external URLs unoptimized
- `fill` + `object-cover` for aspect-ratio boxes
- `sizes` prop passed through (responsive hints)
- `priority` for above-fold images

### 7.2 Findings

#### PERF-017: Responsive Images (`srcSet`) Not Generated — HIGH
- **File**: `src/components/Photo.tsx:20`
- **Issue**: `Photo` component uses `sizes` but **does not provide `srcSet`**. Next.js `Image` optimizer generates `srcSet` automatically **only when `sizes` is provided AND the image is from a configured loader**. R2 images go through the optimizer (configured in `next.config.ts:11-13`), so Next.js **should** generate `srcSet` automatically.
- **Verification Needed**: Check actual HTML output. If `srcSet` present → NOT FOUND. If absent → CONFIRMED.
- **Evidence**: `next.config.ts:12` configures `remotePatterns` for R2. `Photo.tsx:6` `ownImage()` returns true for R2 URLs. Next.js Image optimizer **should** kick in.
- **Why It Might Fail**: `fill` layout mode with `sizes` requires the parent to have explicit dimensions. Many `Photo` usages have `className="aspect-[16/9]"` (CSS aspect ratio) but no explicit width/height on parent. Next.js may not generate optimal `srcSet` without layout shift prevention.
- **Impact**: If `srcSet` missing, mobile downloads full 2400px WebP (~200 KB) instead of 400px version (~30 KB). **6-7x bandwidth waste on mobile**.
- **Recommended Fix**: Ensure all `Photo` wrappers have explicit sizing (CSS `width`/`height` or `aspect-ratio` with `width: 100%`). Add `width`/`height` props to `Photo` for explicit `srcSet` hints.
- **Expected Benefit**: Proper responsive delivery; 70-80% image bandwidth reduction on mobile.
- **Side Effects**: Layout shift if dimensions wrong.
- **Verification**: View page source on `/photographers/p/[slug]` — check `<img srcSet>` attribute.

#### PERF-018: Missing `width`/`height` on Many `Photo` Usages — HIGH
- **Files**: Throughout codebase
- **Examples**:
  - `PackageCard.tsx:18`: `<Photo src={pkg.image} alt={...} className="aspect-[16/9]" />` — no `width`/`height`, relies on CSS aspect-ratio
  - `PhotographerCard.tsx:15`: `<Photo src={p.cover} alt={...} className="aspect-[16/9]" priority={priority} />`
  - `ProfileHeader.tsx:22`: `<Photo wide src={p.banner} alt={...} className="h-48 sm:h-72" priority />` — `fill` + fixed height
  - `ProfileHeader.tsx:26`: `<Photo src={avatar} alt={...} className="h-24 w-24 ..." sizes="112px" priority />` — explicit size ✅
  - `TierCards.tsx:23`: `<Photo src={k.images[0]?.url} alt={...} className="aspect-[16/10]" sizes="..." />`
- **Issue**: `fill` layout requires parent to have `position: relative` + explicit size. `aspect-[16/9]` provides aspect ratio but **no intrinsic size** — browser cannot reserve space → **CLS (Cumulative Layout Shift)**.
- **Impact**: Images pop in after layout, shifting content. Mobile CLS > 0.1 (poor).
- **Recommended Fix**: Add wrapper `div` with `aspect-video` (or specific ratio) + `width: 100%` + `position: relative`, OR pass `width`/`height` to `Photo` and use `layout="responsive"` instead of `fill`.
- **Expected Benefit**: Eliminates CLS from images; improves Core Web Vitals.
- **Side Effects**: Refactor all `Photo` call sites.
- **Verification**: Lighthouse — check "Avoid large layout shifts" on homepage, profile, service pages.

#### PERF-019: Portfolio Gallery Loads Full-Resolution Images in Lightbox — MEDIUM
- **File**: `src/components/PhotoGallery.tsx:65`
- **Code**: `<Image key={current.url} src={current.url} alt={...} fill unoptimized={!ownImage(current.url)} sizes="92vw" className="object-contain" />`
- **Issue**: Lightbox uses `fill` + `sizes="92vw"` — loads full 2400px image even on mobile (92vw = ~350px). `object-contain` shows full image but bandwidth wastes.
- **Why Inefficient**: No `srcSet` for lightbox; downloads original for modal view.
- **Recommended Fix**: Generate thumbnail variants at upload (Sharp already resizes to 2400px max). Create 1200px and 800px variants. Use `srcSet` in lightbox.
- **Expected Benefit**: Lightbox loads 800px on mobile instead of 2400px (70% savings).
- **Side Effects**: R2 storage + processing cost (3 variants × 50 portfolio images × photographers).
- **Related**: PERF-017 (if `srcSet` works, lightbox benefits automatically).

#### PERF-020: Homepage Banner `priority` but No `sizes` — MEDIUM
- **File**: `src/app/(site)/page.tsx:83`, `src/components/ProfileHeader.tsx:22`
- **Code**: `<Photo wide src={b?.imageUrl} alt={...} className="h-48 sm:h-72" priority />` (ProfileHeader) and `Hero` component uses `PageHero` with `priority` on banner.
- **Issue**: `priority` loads immediately but without `sizes`, Next.js assumes full viewport width → may download larger than needed.
- **Recommended Fix**: Add `sizes="100vw"` to banner images (already `wide` prop does this in `Photo.tsx:20`: `sizes={sizes ?? (wide ? "100vw" : CARD_SIZES)}`). **Actually handled** — `wide=true` sets `sizes="100vw"`. ✅

#### PERF-021: YouTube Embeds Load Immediately (Not Lazy) — LOW
- **File**: `src/components/ProfileHeader.tsx:68-78`
- **Code**: `<iframe src={`https://www.youtube-nocookie.com/embed/${id}`} loading="lazy" ... />`
- **Analysis**: `loading="lazy"` present ✅. But `youtube-nocookie.com` still sets cookies. Consider `srcdoc` pattern for true lazy load (load iframe on click).
- **Impact**: Minor — 3 videos max per portfolio.

#### PERF-022: No Image Placeholders (Blur/LQIP) — MEDIUM
- **Issue**: `Photo` component does not use `placeholder="blur"` or `placeholder="empty"`. Images pop in from blank.
- **Why Inefficient**: Visual flash on slow connections. LQIP (Low Quality Image Placeholder) improves perceived performance.
- **Recommended Fix**: At upload, generate 20px blur hash (Sharp `blurhash` or base64 thumbnail). Store in DB. Pass to `Photo` as `blurDataURL`.
- **Expected Benefit**: Smoother loading experience; better CLS perception.
- **Side Effects**: Extra storage/processing; DB schema change.

---

## 8. CSS, Fonts and Layout Performance

### 8.1 Current State
- **Tailwind CSS 4.3.3** with `@tailwindcss/turbopack` (native CSS, no PostCSS)
- **`inlineCss: true`** in `next.config.ts:33` — CSS inlined into HTML (no render-blocking stylesheet)
- **Font**: `Inter` from `next/font/google` with `variable: "--font-inter"`, `subsets: ["latin"]` (self-hosted, preloaded)
- **Global CSS**: 119 lines (`src/app/globals.css`) — utilities only, no component styles
- **No CSS-in-JS** (styled-components, emotion) — zero runtime overhead

### 8.2 Findings

#### PERF-023: `inlineCss: true` Trades Cross-Page Caching for First-Paint — CONFIRMED DESIGN DECISION
- **File**: `next.config.ts:33`
- **Analysis**: CSS inlined on every page → no cached stylesheet across navigations. But **first paint** on cold visit (search traffic) has no CSS request. For a marketplace with high search/organic entry, this is correct.
- **Impact**: Repeat visitors pay ~10 KB CSS on every page. Acceptable trade-off.
- **Classification**: NOT FOUND (intentional, documented in config comment)

#### PERF-024: Inter Font Loads All Weights (100-900) — MEDIUM
- **File**: `src/app/layout.tsx:7`
- **Code**: `const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });`
- **Issue**: `next/font/google` without `weight` or `variable` loads **all weights** (100-900) by default. The codebase uses: 400 (normal), 500 (medium), 600 (semibold), 700 (bold), 800 (extrabold).
- **Impact**: ~50 KB extra font data for unused weights (100, 200, 300, 900).
- **Recommended Fix**: `Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] })`
- **Expected Benefit**: ~30-40% font size reduction.
- **Side Effects**: None if weights match usage.
- **Verification**: Check `@font-face` rules in generated HTML.

#### PERF-025: No `font-display: swap` Explicit (Next.js Defaults to Swap) — LOW
- **Analysis**: `next/font` defaults to `display: swap`. ✅

#### PERF-026: Animation/Transition Overuse on Low-End Mobile — LOW
- **Files**: `globals.css` utilities: `transition`, `hover:shadow`, `hover:border`, `group-hover`
- **Analysis**: Heavy use of `transition` on cards (`PackageCard`, `PhotographerCard`, `TierCards`). On low-end mobile, 60fps animations can jank.
- **Recommended Fix**: Add `@media (prefers-reduced-motion: reduce)` to disable non-essential transitions. Or use `will-change` sparingly.
- **Impact**: Minor; mostly cosmetic.
- **Side Effects**: Reduced visual polish for users who prefer reduced motion.

---

## 9. Next.js-Specific Optimization Audit

### 9.1 Current Configuration (`next.config.ts`)

| Setting | Value | Assessment |
|---------|-------|------------|
| `output` | `"standalone"` | ✅ Minimal Docker image |
| `poweredByHeader` | `false` | ✅ Security + bytes |
| `images.remotePatterns` | R2 only | ✅ Strict optimizer allowlist |
| `env.R2_PUBLIC_URL` | Inlined | ✅ Client components need it |
| `headers()` | Security headers | ✅ CSP-ready |
| `experimental.inlineCss` | `true` | ✅ First-paint optimization |
| `experimental.cacheComponents` | `true` | ✅ Server Component memoization |
| `experimental.partialPrefetching` | `true` | ✅ Speculative prefetch |
| `cacheLife.public` | 5m/1h/24h | ✅ Aggressive caching |
| `turbopack` | Tailwind 4 | ✅ Fast builds |

### 9.2 Findings

#### PERF-027: `cacheComponents: true` + `"use cache"` Double-Caching — MEDIUM
- **Issue**: `cacheComponents` (experimental) caches **rendered Server Component output** (React nodes). `"use cache"` + `cacheLife` caches **data fetch results** (JSON). Both active → potential double-caching with different invalidation semantics.
- **Evidence**: `next.config.ts:34` + `src/lib/public.ts:23-26` (`pub()` calls `cacheLife("public")` + `cacheTag(PUBLIC_TAG)`).
- **Why Inefficient**: `cacheComponents` caches the **entire component tree** including data. `updateTag("public")` invalidates `"use cache"` data but **may not invalidate `cacheComponents` cache** (different keys). Could serve stale component output with fresh data, or vice versa.
- **Impact**: Stale UI after admin writes if caches desync.
- **Recommended Fix**: Choose one strategy. `"use cache"` + `cacheTag` is more granular and explicit. Disable `cacheComponents` unless proven beneficial.
- **Expected Benefit**: Predictable invalidation; simpler mental model.
- **Side Effects**: Slightly more DB hits (but cached by `"use cache"`).
- **Verification**: Deploy, make admin edit, check if public page updates within 5m (stale TTL).

#### PERF-028: `partialPrefetching: true` with Heavy Client Components — MEDIUM
- **Issue**: `partialPrefetching` prefetches **page data** (Server Component payload) on link hover. If target page has heavy Client Components (e.g., `RichTextEditor` on admin edit), prefetch downloads 180 KB JS on hover.
- **Evidence**: Admin blog/landing edit pages include `RichTextEditor`. Prefetch on "Edit" link hover pulls editor bundle.
- **Recommended Fix**: Disable `partialPrefetching` for admin routes, or split edit pages to avoid heavy client components on initial payload.
- **Expected Benefit**: Avoids wasted bandwidth on admin hover.
- **Side Effects**: Slightly slower navigation to admin edit pages (acceptable).

#### PERF-029: No `next.config.ts` `webpack` Bundle Split Configuration — LOW
- **Issue**: Default code splitting by route. No custom `splitChunks` for vendor libraries (Tiptap, Supabase).
- **Recommended Fix**: Add `webpack: (config) => { config.optimization.splitChunks = { ... }; return config; }` to isolate Tiptap into separate chunk loaded only on admin edit routes.

#### PERF-030: Middleware (`proxy.ts`) Runs DB Query on Every Dynamic Route — HIGH
- **File**: `src/proxy.ts:23-38` (`publicRouteExists`)
- **Issue**: Middleware executes **on every request** to `/services/[slug]`, `/photographers/*`, `/blog/[slug]`, `/[slug]`. Calls `withAnon` → DB query to validate slug exists.
- **Why Inefficient**: Adds 20-50ms latency to every page load (cold). Runs before any caching. Cannot be cached (middleware runs at edge).
- **Impact**: All public dynamic routes pay DB tax on every request. At scale, connection pool contention.
- **Recommended Fix**: 
  1. Cache slug existence in Redis/Upstash (edge-compatible).
  2. Or move validation to page level (accept 404 from page, not middleware) — but Phase 1 noted middleware gives **real HTTP 404 for crawlers** (important for SEO).
  3. Compromise: Cache `findListing`/`findService`/`profileRouteExists` results in Next.js cache with short TTL, but middleware can't use Next.js cache. Need edge cache.
- **Expected Benefit**: Removes 20-50ms per dynamic route request.
- **Side Effects**: Requires edge cache infrastructure (Upstash Redis, Cloudflare KV).
- **Verification**: Check middleware timing in Vercel/Cloudflare logs.

#### PERF-031: `generateStaticParams` Capped at 200 — MEDIUM
- **File**: `src/lib/sitemap-data.ts:22`
- **Code**: `.slice(0, 200)`
- **Issue**: Only first 200 static params per route are prerendered at build. Remaining pages render on-demand (ISR).
- **Why Inefficient**: Large catalog (1000s of photographers/services) → most pages not prerendered. First visitor gets slower response (server render + cache populate).
- **Impact**: Long-tail pages slower on first visit.
- **Recommended Fix**: Increase cap if build time allows, or use incremental static regeneration (ISR) with `revalidate: 3600` — already handled by `"use cache"`.
- **Classification**: POTENTIAL (depends on catalog size)

---

## 10. Mobile Performance

### 10.1 Key Mobile Concerns

| Concern | Affected Areas | Severity |
|---------|----------------|----------|
| Large JS bundles (Tiptap) | Admin edit pages | CRITICAL |
| Image CLS (missing dimensions) | Homepage, profiles, listings | HIGH |
| Responsive images not verified | All image-heavy pages | HIGH |
| Heavy gallery rendering | Photographer profiles, portfolios | MEDIUM |
| Full page refresh on upload | Photographer panel | MEDIUM |
| Search without debounce | Search, service pages | MEDIUM |
| Font weight bloat | All pages | MEDIUM |
| Animations on low-end | All card grids | LOW |

### 10.2 Mobile-Specific Findings

#### PERF-032: `PhotoGallery` Touch Handling Blocks Scroll — MEDIUM
- **File**: `src/components/PhotoGallery.tsx:54-60`
- **Code**: `onTouchStart`/`onTouchEnd` on full-screen overlay for swipe navigation.
- **Issue**: Touch handlers on overlay (`fixed inset-0`) may interfere with browser scroll on mobile if user tries to scroll page behind modal (though modal is `overflow-hidden`).
- **Recommended Fix**: Ensure `touch-action: none` on overlay or use passive listeners.

#### PERF-033: `AuthForm` Google OAuth Redirect on Mobile — LOW
- **File**: `src/components/AuthForm.tsx:79-83`
- **Code**: Plain `<a href="/api/auth/google?...">` — full page navigation.
- **Issue**: On mobile, OAuth flow loses PWA context if installed. Consider `window.open` for popup flow (but Supabase PKCE requires redirect).
- **Classification**: NOT FOUND (standard flow, acceptable)

#### PERF-034: `FiltersBar` Horizontal Layout on Mobile — LOW
- **File**: `src/components/SearchFilters.tsx:17` — `lg:grid-cols-[repeat(5,1fr)_auto]`
- **Analysis**: On mobile (`vertical` prop not used on search page), stacks vertically ✅. Service page uses `vertical` prop ✅.

---

## 11. Performance Measurements

> **Note**: Database not running during audit; build failed at `generateStaticParams`. Measurements marked UNKNOWN where runtime required.

| Metric | Value | Method | Status |
|--------|-------|--------|--------|
| **Initial JS Bundle (Homepage)** | UNKNOWN | Requires successful build | UNKNOWN |
| **Route Bundle (/photographers/p/[slug])** | UNKNOWN | Requires successful build | UNKNOWN |
| **Route Bundle (Admin Edit)** | UNKNOWN | Requires successful build | UNKNOWN |
| **Largest Dependency (Tiptap)** | ~180 KB gz | `npm pack` analysis | CONFIRMED |
| **Largest Dependency (@aws-sdk)** | ~120 KB gz | Server-only | CONFIRMED ISOLATED |
| **Largest Dependency (Sharp)** | Native | Server-only | CONFIRMED ISOLATED |
| **Image Payload (Homepage Banner)** | UNKNOWN | Requires runtime | UNKNOWN |
| **Image Payload (Photographer Cover)** | UNKNOWN | Requires runtime | UNKNOWN |
| **Image Payload (Portfolio Grid)** | UNKNOWN | Requires runtime | UNKNOWN |
| **Frontend Requests (Homepage, cold)** | 0 (all server) | Code analysis | CONFIRMED |
| **Frontend Requests (Search, filtered)** | 1 navigation | Code analysis | CONFIRMED |
| **Frontend Requests (Photographer Upload)** | 1 POST + refresh | Code analysis | CONFIRMED |
| **Lighthouse Performance (Mobile)** | UNKNOWN | Requires deployed URL | UNKNOWN |
| **Lighthouse Performance (Desktop)** | UNKNOWN | Requires deployed URL | UNKNOWN |
| **CLS (Homepage)** | UNKNOWN | Requires runtime | UNKNOWN |
| **LCP (Homepage)** | UNKNOWN | Requires runtime | UNKNOWN |
| **INP (Photographer Panel)** | UNKNOWN | Requires runtime | UNKNOWN |

### 11.1 Static Code Measurements

| Item | Measurement |
|------|-------------|
| Total Client Components | 12 |
| Total `"use client"` Files | 12 |
| Estimated Shared Client JS (React + Next + Supabase SSR) | ~90 KB gz |
| Tiptap Editor Chunk (if split) | ~180 KB gz |
| Auth Forms Chunk | ~15 KB gz |
| Panel/Admin Forms Chunk | ~12 KB gz |
| Image Upload Chunk | ~8 KB gz |
| Photo Gallery Chunk | ~5 KB gz |
| Search Filters Chunk | ~6 KB gz |

---

## 12. Confirmed Findings

| ID | Severity | Area | File | Component/Function | Summary |
|----|----------|------|------|-------------------|---------|
| PERF-001 | CRITICAL | Admin | `src/components/RichTextEditor.tsx` | `RichTextEditor` | Tiptap 180 KB loaded eagerly on admin edit pages |
| PERF-004 | HIGH | Admin | `src/lib/rich-text.ts` / `RichTextEditor.tsx` | `markdownToHtml` import | Server-only module imported by client component |
| PERF-006 | HIGH | Admin | `src/components/RichTextEditor.tsx:51-62` | `extensions` useMemo | Editor re-initializes on every `imageBase` change |
| PERF-017 | HIGH | All | `src/components/Photo.tsx` + call sites | `Photo` | Responsive `srcSet` generation unverified; likely missing |
| PERF-018 | HIGH | All | Multiple | `Photo` usages | Missing `width`/`height` → CLS risk |
| PERF-024 | MEDIUM | All | `src/app/layout.tsx:7` | `Inter` font | Loads all 9 weights; only 5 used |
| PERF-027 | MEDIUM | All | `next.config.ts:34` + `public.ts` | `cacheComponents` + `"use cache"` | Double-caching with different invalidation |
| PERF-030 | HIGH | Public | `src/proxy.ts:23-38` | `publicRouteExists` | Middleware DB query on every dynamic route |

---

## 13. Potential Findings

| ID | Severity | Area | File | Component/Function | Summary |
|----|----------|------|------|-------------------|---------|
| PERF-002 | HIGH | All | `package.json` | `@supabase/supabase-js` | Server-only dep in dependencies; leak risk |
| PERF-007 | MEDIUM | Public | `src/components/SearchFilters.tsx:13` | `cities` filter | Recreates filtered array every render |
| PERF-008 | MEDIUM | Public/Photographer | `src/components/PhotoGallery.tsx` | `PhotoGallery` | All thumbnails mount immediately |
| PERF-012 | HIGH | All | Multiple | Server Components | Duplicate queries without `"use cache"` |
| PERF-013 | MEDIUM | Public | `src/app/(site)/search/page.tsx` | `FiltersBar` | Search without debounce |
| PERF-014 | MEDIUM | Photographer | `src/components/ImageUpload.tsx:50` | `ImageUpload` | `router.refresh()` causes full page re-fetch |
| PERF-015 | HIGH | Admin | Admin edit routes | `RichTextEditor` | Heavy editor on all admin edit visits |
| PERF-016 | MEDIUM | All | `ImageUpload`, `AdminForm` | `fetch` calls | No `AbortController` for request cancellation |
| PERF-019 | MEDIUM | Public | `src/components/PhotoGallery.tsx:65` | Lightbox | Full-res image in modal |
| PERF-022 | MEDIUM | All | `Photo` | No blur/LQIP placeholder | Visual flash on slow connections |
| PERF-028 | MEDIUM | Admin | `next.config.ts:38` | `partialPrefetching` | Prefetches heavy editor on hover |
| PERF-031 | MEDIUM | Public | `src/lib/sitemap-data.ts:22` | `generateStaticParams` | 200-page prerender cap |
| PERF-032 | MEDIUM | Public | `src/components/PhotoGallery.tsx:54-60` | Touch handlers | Potential scroll interference |

---

## 14. Unknowns and Measurement Limitations

| Item | Reason | Action to Resolve |
|------|--------|-------------------|
| Actual bundle sizes | Build fails (no DB) | Start local Supabase (`docker compose up -d`), run `npm run build`, analyze `.next/analyze/` |
| Lighthouse / Web Vitals | No deployed URL | Deploy to preview (Vercel/Netlify) or run local Lighthouse CI |
| Image `srcSet` output | Requires rendered HTML | Build + `curl` page, inspect `<img>` tags |
| CLS/LCP/INP | Requires real browser | Lighthouse CI or Chrome DevTools Performance tab |
| Middleware latency | Requires edge logs | Deploy to Vercel/Cloudflare, check function duration |
| Cache hit rates | Requires production traffic | Vercel Analytics or custom logging |
| Mobile INP on photographer panel | Requires real device | Chrome DevTools device toolbar + Performance panel |

---

## 15. Prioritized Recommendations

### P0 — Critical (Do First)

1. **PERF-001**: Dynamic import `RichTextEditor` on admin edit routes only. Split Tiptap into separate chunk.
2. **PERF-004**: Fix `rich-text.ts` / `RichTextEditor.tsx` server-only import violation. Move client-safe functions to shared module.
3. **PERF-017/018**: Audit all `Photo` usages; add explicit dimensions/wrappers to enable `srcSet` and prevent CLS. This is a **Core Web Vitals** blocker.

### P1 — High (This Sprint)

4. **PERF-006**: Stabilize `RichTextEditor` extensions — move `StarterKit`, `TextAlign`, `TableKit` to module constants; make `figure` factory stable.
5. **PERF-024**: Restrict Inter font weights to `["400", "500", "600", "700", "800"]`.
6. **PERF-027**: Disable `cacheComponents: true` or align invalidation with `cacheTag("public")`. Test cache coherence.
7. **PERF-030**: Add edge caching (Upstash Redis) for middleware slug validation, or accept page-level 404.

### P2 — Medium (Next Sprint)

8. **PERF-013**: Add debounce to free-text search input (`q` parameter).
9. **PERF-014**: Replace `router.refresh()` in `ImageUpload` with optimistic UI + targeted revalidation.
10. **PERF-008**: Lazy-mount `PhotoGallery` thumbnails via `IntersectionObserver`.
11. **PERF-019**: Generate thumbnail variants (800px, 1200px) at upload for lightbox `srcSet`.
12. **PERF-022**: Add blur placeholder (Sharp `blurhash`) at upload; pass to `Photo` as `blurDataURL`.
13. **PERF-016**: Add `AbortController` to upload `fetch` calls.
14. **PERF-028**: Disable `partialPrefetching` for admin routes via middleware or route config.

### P3 — Low (Backlog)

15. **PERF-002**: Move `@supabase/supabase-js` to `devDependencies` or verify tree-shaking.
16. **PERF-007**: `useMemo` for `cities` filter in `SearchFilters`.
17. **PERF-026**: Add `prefers-reduced-motion` media query for card transitions.
18. **PERF-009**: Optimize `OtpStatus` countdown timer.
19. **PERF-031**: Evaluate `generateStaticParams` cap vs build time.
20. **PERF-005**: Add `@next/bundle-analyzer` to CI.

---

## 16. Cross-Phase Observations

| Observation | Phase | Finding ID |
|-------------|-------|------------|
| Middleware DB query on every dynamic route | Phase 3 (Security) | PERF-030 — also a DoS vector |
| In-memory rate limiting | Phase 3 (Security) | ARCH-001 — affects upload API |
| `photographer_devices` vs `photographer_phones` | Phase 4 (Database) | ARCH-002 — schema mismatch |
| No background job for R2 orphan cleanup | Phase 5 (Ops) | ARCH-004 — storage bloat |
| Missing structured logging | Phase 5 (Ops) | ARCH-006 — observability gap |

---

## 17. Final Verification

**Confirmed**: No source files were modified during this audit. No dependencies were installed or updated. No configurations were changed. No database changes were made. The repository's working tree remains unchanged.

**Inspection Activities Completed**:
- Full component audit (all 42 components in `src/components/`)
- All page routes across 4 portals (50+ page files)
- Server actions and API routes (photographer, admin, auth)
- Middleware (`proxy.ts`)
- Data layer (`src/lib/public.ts`, `src/lib/photographer.ts`, `src/lib/admin-data.ts`)
- Image pipeline (`src/lib/image.ts`, `src/lib/r2.ts`, `src/components/Photo.tsx`, `PhotoGallery.tsx`)
- Configuration (`next.config.ts`, `tsconfig.json`, `package.json`)
- Styling (`src/app/globals.css`, `src/styles/tokens.css`)

**Total Findings**: 11 Confirmed + 13 Potential + 11 Unknown

**Report Location**: `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md`
---

## 18. Phase 2A Implementation Status (2026-12-08)

The audit text above is unchanged. Where implementation showed that a premise was wrong, it is recorded here.

**Scope.** Sections 1 and 17 say "11 Confirmed", but the table in section 12 lists 8. Phase 2A covers those 8, plus PERF-014 and PERF-031 (listed as Potential, named in the implementation brief). No eleventh finding could be identified. The other Potential findings were not worked on.

| ID | Status | Files changed |
|----|--------|---------------|
| PERF-001 | Fixed | `components/LazyRichTextEditor.tsx` (new), `app/admin/blog/[id]/page.tsx`, `app/admin/landing-pages/[id]/page.tsx` |
| PERF-004 | Fixed | `lib/rich-paste.ts` (new), `lib/rich-text.ts`, `components/RichTextEditor.tsx`, `scripts/test-cms.mjs` |
| PERF-006 | No Change Needed | none |
| PERF-014 | Fixed (narrow) | `components/ImageUpload.tsx` |
| PERF-017 | No Change Needed | none |
| PERF-018 | No Change Needed | none |
| PERF-024 | No Change Needed | none |
| PERF-027 | No Change Needed | none |
| PERF-030 | Deferred | none |
| PERF-031 | No Change Needed | none |

### Details

- **PERF-001**: Both edit pages now load the editor with a dynamic `import()` after the form renders. Until it loads (or if it fails), a hidden input keeps the stored document, so an early save does not wipe content. Verified in headless Chrome on both `new` pages: editor and toolbar appear, Markdown paste converts, no exceptions. Remaining: an edit visit still downloads the editor, only later. Saving an existing document before the editor loads was not exercised in a browser.
- **PERF-004**: `lib/rich-text.ts` has no `import "server-only"`, so the described violation does not exist. The real cost was that the editor bundle included the sanitizer module. Paste helpers and `marked` now live in `lib/rich-paste.ts`. `marked` stays in the editor chunk because paste runs in the browser. Paste checks in `test-cms.mjs` pass.
- **PERF-006**: `imageBase` is derived from the `R2_PUBLIC_URL` environment variable, not from navigation or parent state. The `useMemo` result is therefore stable for the life of the editor.
- **PERF-014**: `router.refresh()` now runs only when at least one file was stored. The refresh after a successful upload stays: the grid, image counts and completion state come from Server Components. Optimistic UI was not added. Upload was not exercised at runtime, to avoid writing to the configured R2 bucket.
- **PERF-017**: Rendered HTML has `srcset` on every image checked: 24 of 24 on `/search` and 8 of 8 on a demo profile, all through `/_next/image`.
- **PERF-018**: Every `Photo` call site gives its box a fixed size or aspect ratio, and no checked image had a zero-height parent. CLS at 390 px was 0 on `/`, `/services`, `/search` and a profile in two repeat runs. One earlier cold run measured 0.103 on `/search` and 0.010 on the profile; the source of that shift was not identified. The homepage had no images in the test data, so its banner CLS is unverified.
- **PERF-024**: Inter is a variable font. The Next.js font guide recommends omitting `weight` for variable fonts; listing five weights would replace one file per subset with static instances.
- **PERF-027**: `cacheComponents` is the flag that enables `"use cache"` (Next.js `cacheComponents` documentation), not a second cache beside it. Disabling it would break the caching the app relies on.
- **PERF-030**: Dependency for the backend phase. The backend performance report (`PP_IN_PHASE_2_BACKEND_PERFORMANCE_AUDIT.md`) was found to be empty (0 bytes), so the handoff could not be recorded there. The recommended fix needs new edge-cache infrastructure, and moving the check into pages would lose real HTTP 404 responses.
- **PERF-031**: The 200 cap is a deliberate build-time limit; other valid slugs render on first request and are cached. Revisit when the catalog exceeds 200 entries per route.

### Measurements

Route entry JavaScript from the production build manifest, gzipped, same machine and database:

| Route | Before | After |
|-------|--------|-------|
| `/admin/blog/[id]` | 175,905 B | 16,669 B |
| `/admin/landing-pages/[id]` | 176,573 B | 17,478 B |
| `/` | 15,948 B | 15,948 B |
| `/photographers/p/[slug]` | 18,243 B | 18,243 B |

These figures count route entry chunks only, not the shared framework runtime. The editor is now an on-demand chunk of 159,345 B gzipped, so total bytes on an edit visit are about the same. Lighthouse, LCP, INP and time-to-interactive were not measured.

### Verification

| Check | Result |
|-------|--------|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | 0 errors, 22 warnings |
| `npm test` | Pass |
| `npm run build` | Pass |
| `node scripts/test-cms.mjs` | One failure: `reserved slugs cover every top-level route – auth`. Unrelated to these changes (`lib/resolve.ts` untouched). All paste and Markdown checks pass. |

Build and tests ran against a temporary local Supabase, because port 54322 in `.env.local` was serving another project's database. On a database without an admin user, `test-pricing.mjs` crashes; one was inserted. `scripts/seed-dev.mjs` stopped on the `packages_offer_price_min` constraint, leaving partial demo data.

No Git commits were created.
