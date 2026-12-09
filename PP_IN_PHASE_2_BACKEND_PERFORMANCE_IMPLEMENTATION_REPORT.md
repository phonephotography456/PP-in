# PP.In Phase 2B: Backend Performance Implementation Report

Date: 2026-12-08

This is **not** the original backend audit. `PP_IN_PHASE_2_BACKEND_PERFORMANCE_AUDIT.md` is empty and was left untouched. The `BACKEND-001` to `BACKEND-027` IDs cited by other audits are not reused or mapped here.

## 1. Summary

| | Count |
|---|---|
| Confirmed problems | 6 |
| Fixed | 4 |
| Deferred | 2 (PERF-030, BACKEND-NEW-005) |

The measured gains are fewer database statements and no open transaction during image uploads. Page response time did not measurably change on a local database.

## 2. Fixed

### BACKEND-NEW-001: R2 upload ran inside a database transaction
- **Where:** `src/app/api/photographer/uploads/route.ts`
- **Before:** `putImage()` (a network call) ran inside `withUser`, while holding a `FOR UPDATE` row lock on the photographer, an advisory lock for package and portfolio uploads, and one of 5 pooled connections.
- **Cost:** Connection and lock time grew with R2 latency.
- **Change:** The route reads the caller's profile ID in a short transaction, uploads to R2, then runs the same checks and insert in the write transaction. If any check, insert or commit fails, the stored object is deleted.
- **Trade-offs:** A rejected upload (unknown target, image limit, deactivated account) now costs one upload and one delete. Each upload uses one extra short transaction. If the process dies between upload and commit, or the delete fails, an unreferenced file remains (`scripts/r2-orphans.mjs` exists for orphans).

### BACKEND-NEW-002: One query per image when checking for unused uploads
- **Where:** `unused()` in `src/app/admin/actions.ts`
- **Before:** A loop ran an eight-table `exists` query once per image URL, inside the admin transaction.
- **Change:** One statement checks all URLs. The set of references checked is unchanged.

### BACKEND-NEW-003: Location looked up twice for two-segment listing URLs
- **Where:** `findListing()` in `src/lib/resolve.ts`
- **Before:** `/photographers/[state]/[segment]` loaded the state and its cities, then loaded both again to test whether the segment is a city. This runs in `proxy.ts` on every request.
- **Change:** The city is looked up in the list already loaded.

### BACKEND-NEW-004: Two round trips to set up every RLS transaction
- **Where:** `src/db/with-anon.ts`, `src/db/with-user.ts`
- **Before:** JWT claims and role were set by two statements.
- **Change:** One statement: `set_config('request.jwt.claims', …, true), set_config('role', …, true)`.
- **Security check:** In Postgres, `current_user` and `auth.uid()` matched the intended role and user, the role reverted after the transaction, and `anon` was still denied `app_private`. This touches the code that applies RLS, so please review it.

## 3. Deferred

### PERF-030: Database lookup in `proxy.ts` on every public dynamic request
- **Routes:** `/services/*`, `/photographers/*`, `/blog/*` and single-segment landing slugs. The lookup runs on every matched request, including ones whose page is cached.
- **Needed:** It gives crawlers a real HTTP 404, so removing it would change behaviour.
- **Current cost:** One transaction of 5 to 6 statements per request (measured, after the fixes above).
- **Caching safety:** Publishing, unpublishing, deleting, and approving or deactivating change the correct answer. A cache would need invalidation on all of these, across instances.
- **Dependency (Phase 5):** A hosting platform decision, then approval of a shared cache. No cache was added.

### BACKEND-NEW-005: Every write invalidates the whole public cache
- **Where:** `run()` in `src/app/admin/actions.ts` and `src/app/photographer/(panel)/actions.ts`, and the photographer upload route.
- **Behaviour:** `updateTag("public")` or `revalidateTag`, plus `revalidatePath("/", "layout")`, run even when nothing public changed, for example when an unapproved photographer saves a profile.
- **Why deferred:** Narrower invalidation needs a tag design across all public reads. A missed tag would show stale or withdrawn content. `src/lib/cache-tags.ts` defines granular tags that are not in use. The cost was not measured.

## 4. Potential improvements, not changed

| Item | Reason left alone |
|---|---|
| `sitemap.ts` reads each landing page and its result count separately | Reads are cached; page count is small |
| `getCoverage()` aggregates rows in JavaScript | Cached; no measured cost |
| `getProfileService()` runs its first lookups one after another | Cache-miss path only |
| Panel layout and page each open their own transaction | Small, and merging couples layout to pages |
| 1% probabilistic rate-limit cleanup inside a request | Already tracked as DB-040 (Phase 4) |

Count and data queries for pagination already run together, and no change was made. The shared limiter in `src/lib/rate-limit.ts` already uses one statement per check; no limiter was added.

## 5. Measurements

Same machine, throwaway local Supabase, production build, before and after.

Statements per warm request (includes `begin` and `commit`):

| Route | Before | After |
|---|---|---|
| `/photographers/maharashtra/mumbai` | 9 | 6 |
| `/photographers/maharashtra` | 7 | 6 |
| `/services/birthday` | 6 | 5 |
| `/photographers/p/demo-mumbai-moments` | 6 | 5 |

| Measure | Before | After |
|---|---|---|
| Open transactions during R2 upload (profile and portfolio) | 1 | 0 |
| Usage-check statements when deleting a post with 3 images | 3 | 1 |

Median response time over 100 requests ranged from 68 to 88 ms before and 78 to 101 ms after. This is local noise or worse, not an improvement: database round trips here take well under a millisecond. Any latency benefit with a remote database is expected, not measured.

R2 was replaced by a stub with a 300 ms delay and fake credentials. Nothing was sent to the real bucket.

## 6. Verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | 0 errors, 22 warnings |
| `npm test` | Pass |
| `npm run build` | Pass |
| `test-admin`, `test-photographer`, `test-reviews` | Pass (11, 46, 36 checks) |
| Four unknown slugs | HTTP 404 before and after |
| Upload route: success and not-found cases | Same status codes and messages before and after |
| Blog delete in headless Chrome | Unused images removed, shared image kept, same before and after |
| `test-cms.mjs` | 1 failure: reserved slug `auth` (present in Phase 2A too) |
| `test-public.mjs` | 113 pass, 3 fail (below) |

`test-public.mjs` failures: two video checks fail, and the script contains no insert of portfolio-segment videos, so it looks out of date. The third is its cleanup step failing with `ECONNREFUSED`. This script was not run before the changes, so there is no baseline for it.

Not run: `test-uploads.mjs` (writes to the real R2 bucket). Not exercised: concurrent uploads, and package-image upload success.

## 7. Dependencies

- **Phase 3:** Review the RLS setup change (BACKEND-NEW-004).
- **Phase 4:** DB-040 rate-limit cleanup. No migration was added in Phase 2B.
- **Phase 5:** Hosting decision and shared cache for PERF-030; scheduled R2 orphan cleanup.

No Git commits were created.
