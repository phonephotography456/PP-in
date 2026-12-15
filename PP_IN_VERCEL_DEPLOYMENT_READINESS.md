# PP.In: Vercel deployment readiness audit

Date: 2026-12-15 (afternoon, IST). Written for: you, the PP.In owner, to decide whether the current code is safe to deploy to Vercel.

## Verdict: CONDITIONAL GO

The code is compatible with production (migrations 0056 to 0059 are applied), builds, type-checks and passes the relevant suites. **Do not deploy it as the repository stands.** Four things must be settled first (section 6): a test password that would fail the CI secret scan, an explicit choice on `vercel.json`, a decision to keep the audit reports out of the public repository, and a pull-request route so CI runs before anything reaches production. Two facts also changed the picture: **the live site already runs the Phase 2 to 6 code and is already indexable** (section 4), so this deploy is an upgrade of a live site, not a first launch.

**Inspection only.** Nothing was committed, pushed, staged, deployed or changed. No production setting or environment variable was touched. No secret value was printed. Production database access was read-only (SELECT queries). The only file written is this report.

Evidence tags: **[V]** verified in this audit; **[P]** read from production or the live site in this audit (public requests and read-only queries); **[R]** result seen earlier today on the same, unchanged code; **[H]** from an earlier report; **[X]** could not be verified.

## 1. Git review

| Item | Result |
|---|---|
| Branch / latest commit | `main` at `91a7cbd` "30" (2026-12-12 21:18 IST) [V] |
| Remote | `origin` = `github.com/phonephotography456/PP-in`. `git ls-remote` shows remote `main` is also `91a7cbd`, so local and remote are identical and **every change below is unpushed** [V] |
| Working tree | Not clean: **48 modified files, 24 untracked entries (27 files)**; nothing staged; no stash; no deletions [V] |
| Diff size | 48 files, 919 insertions, 339 deletions in tracked files [V] |
| Your own edits | `next.config.ts` (build concurrency 2, retry 2) and `src/db/index.ts` (`connect_timeout` 5 to 10) are present and untouched [V] |
| Repository visibility | **Public**; `main` is **not protected**; the account has admin rights [P] |
| Ignored files that matter | `vercel.json` (`/*.json` rule), `.vercel/` (project link), `.env.local`. About 70 scratch files (`test_data*.sql`, `login*.json`, `cookies.txt`, `seed-credentials.local.json`, and others) are ignored and stay ignored [V] |

**What each file group is**

| Group | Needed for the deploy? |
|---|---|
| `src/**` (32 modified, including your `src/db/index.ts`; 6 new: `offers.ts`, `page-window.ts`, `route-memo.ts`, `PhotographerPicker.tsx`, `ReviewItem.tsx`, `ReviewList.tsx`) | **Yes**: the application |
| `next.config.ts`, `src/db/index.ts` | Yours; included in the build (see section 7 for a separate commit) |
| `supabase/migrations/0056` to `0059` | **Yes, for the record and for CI**: already applied to production; the repository must hold them so history matches and CI can rebuild a database |
| `supabase/rollback/` (4 files) | Optional, useful |
| `scripts/*` (14 modified, 5 new tests/tools), `docs/RANKING_ENGINE.md` | Not used by Vercel; CI runs several of them; keep with the change |
| `PP_IN_*` reports (8 new) | **No**: do not commit to a public repository (section 5) |

## 2. Database compatibility

**The code is compatible with production.** [P][V]

| Check | Result |
|---|---|
| Production vs the local database the code was tested on (public and private schema) | **Identical**: columns (260), constraints (94), indexes (98), triggers (46), policies (60, same fingerprint), enums (11), views (1), the cron job; no function body differs; nothing exists only locally |
| Objects the new code calls | `process_package_rank()` (returns integer; the code reads it as seconds to wait), `process_package_rank_cron()`, `my_photographer_reviews_page(integer,integer)`, the queue and state tables: **all exist in production**, executable as the app role (`postgres`, owner of the functions) |
| Ranking queue and background processing | Queue empty; `process-package-rank` runs every 30 s and succeeded 4 of 4 in its first minutes; nightly job unchanged [P] |
| Review pagination | `Load More` uses an uncached read as the public (`anon`) role over existing tables and indexes; no new object needed |
| Deployment order | **Migrations first (done), code second.** No new environment variable is needed (section 4) |
| Old code on the new database | Already running: the live site answers 200 on `/`, `/search`, `/locations`, `/services`, `/api/health` [P]. So rolling the code back later is safe |
| Differences found in production, all pre-existing and none caused by this work | See section 5, items 4 and 5 |

## 3. Build and test verification

Run today on the current working tree (fresh `.next`), local database at migration 0059, R2 faked, no network to production.

| Check | Result | Notes |
|---|---|---|
| `next build` | **PASS** | Compiled in 30.6 s; no errors [V] |
| `tsc --noEmit` | **PASS** | 0 errors [V] |
| ESLint | **PASS** | 0 errors, **27 warnings**. These are existing style warnings (unused variables and similar); the count rose by one from the new test script. None is new in kind [V] |
| `test-rls` | PASS 200 / 200 [V] | |
| `test-database` | PASS 27 / 27 [V] | includes queue, 30 s interval, failed run, cron wait |
| `test-pricing` | PASS 23 / 23 [V] | |
| `test-ranking.sql` | PASS [V] | |
| `test-reviews` | PASS 41 / 41 [V] | |
| `test-photographer` | PASS 46 / 46 [V] | |
| `test-admin` | PASS 12 / 12, 2 skipped [V] | skipped: no matching local data |
| `test-cms` | PASS 54 / 54 [V] | |
| `test-cache` | PASS 51 / 51, 1 skipped [V] | skipped: no published blog post locally |
| `test-pagination` | PASS [V] | |
| Application-level ranking (`test-rank-app`), 23 checks | PASS 23 / 23 [R] | price change, review inside the interval, failed recalculation and recovery, cache invalidation |
| Browser suites: reviews 34, cache 9, CMS 57, portals 49, forms 63, uploads 81 | PASS [R] | run earlier today; **no source file has changed since the build** (checked), so they still describe this code. Uploads and forms ran on faked storage, not real R2 |
| `test-auth`, `test-security` (with app), `test-seo`, `test-public` | PASS 47, 77, 188, 116 [R] | `test-auth` ran before the last session's changes (auth code untouched since) |

**Failures:** none today. **Existing:** CI on GitHub **fails** on the code already on `main`: the `verify` job stops at `npm test` with a test-fixture phone-number collision in `scripts/test-rls.mjs` (runs on 2026-12-12 and the scheduled run on 2026-12-14); the `secrets` and `image` jobs pass [P]. The working tree contains the fix to that test. CI has not yet run on the new code.

## 4. Vercel readiness

| Item | Finding |
|---|---|
| Production branch and commit | The repository default branch is `main`; GitHub shows Vercel status **success** for `91a7cbd`, so Vercel builds `main` on push [P]. **Deploy-on-push is on:** any push to `main` triggers a production build and deployment, with or without a green CI |
| What is live now | The live site already has `/api/health`, `/api/health/live` and `/llms.txt` returning 200, which did not exist in the earlier snapshot. **It runs the commit `91a7cbd` code (Phases 2 to 6), not the older commit recorded on 2026-12-09** [P]. The earlier reports are out of date on this |
| Indexing | The live site is **indexable now**: `robots.txt` allows crawling and the pages carry `index, follow` [P] |
| Function region | Response header `x-vercel-id: bom1::bom1…`: the functions run in **Mumbai (bom1)**, while the database is in **Tokyo (ap-northeast-1)** [P]. `vercel.json` (region `hnd1`, Tokyo) is **ignored by Git**, so it is not used. That is the current, working behaviour |
| `vercel.json` | Untracked and ignored (`.gitignore` rule `/*.json`). **Decision needed (section 6, item 2).** Committing it as is would move functions from Mumbai to Tokyo on the next deploy: a behaviour change that would speed the database calls but add distance for visitors |
| Cloudflare | In front of Vercel (`server: cloudflare`). The home page is served from Cloudflare cache (`cf-cache-status: HIT`); a listing page showed `BYPASS` [P]. So **some caching rules are already active**, unlike the earlier note ("prepared, not applied"). Whether purge-on-publish is configured depends on `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` in Vercel, which cannot be read [X] |
| Environment variable names the code needs | `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`, `TRUSTED_PROXY_HOPS`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `GTM_ID`, `ALLOW_INDEXING`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`, optional: contact email, phone and WhatsApp, `AUTH_OTP_EXPIRY_SECONDS`, `AUTH_RESEND_COOLDOWN_SECONDS`, the Google and Bing verification codes. **The new code introduces no new variable** (compared against the committed code) [V] |
| Variables in Vercel | **Not verifiable.** The Vercel CLI here is signed in as `impetus2024` (team Impetus), which cannot open the linked project `pp-in` ("Could not retrieve Project Settings") [V]. Production variable names and values, Preview variables, the build command and the region setting could not be read [X] |
| Supabase connection configuration | Production `DATABASE_URL` should be the transaction pooler (port 6543); the live app does connect through the Supavisor pooler as `postgres` [P]. The new code needs the same single connection and the `set_config`-per-transaction pattern the app already uses |
| R2 | One bucket serves the live site. `.env.local` points at the same bucket, so local tests must never use real R2 keys (a mistaken run wrote 8 test images on 12-14; deleted and verified). **The code change to "copy package" has never run against real R2** (tested on a fake and on local S3 storage) [R] |
| Authentication and email | The code is unchanged in the auth area. Email is Supabase Auth with SendPulse SMTP; the SMTP settings live in the Supabase dashboard and could not be read. Supabase email delivery after rotation is unverified [X] |
| Build on Vercel | The build prerenders public pages against the database in the Production environment's `DATABASE_URL` (read-only queries as `anon`). `next.config.ts` keeps your lower prerender concurrency. Build time is not a concern at this data size [V] |
| Preview deployments | A pull request will trigger a Preview build. It uses the **Preview** environment's variables; whether they exist (or point at production) is unknown [X]. A Preview build that fails for missing variables is harmless to production |
| Background work on Vercel | After a write, the app waits and retries (up to three waits of at most 30 s, and a 65 s wait after a failed run) in `after()`. If the function's duration limit is shorter, the wait is cut off. The effect is limited: the database job still drains the queue within about a minute, and only cache expiry of the affected pages may be late (home 30 min) [A] |

## 5. Security and operational findings

| # | Finding | Severity | Evidence |
|---|---|---|---|
| 1 | **SendPulse SMTP password rotation: not verified.** No record shows it was rotated; `.env.local` still holds a SendPulse password of unknown age and the Supabase Auth setting could not be read | High (existing) | [X] |
| 2 | **One secret-scan finding in a file that would be committed:** `scripts/test-rank-app.mjs`, line 21, rule `generic-api-key`, a throwaway password for local test users. The CI `secrets` job scans Git history, so this file would **fail CI** | Must fix before commit | Gitleaks 8.30.1, redacted, tested with a positive control [V] |
| 3 | **Git history and the other 542 files are clean** (36 commits scanned: no findings). `.env.local` is ignored and holds the only real secrets; none is in a file intended for GitHub | Info | [V] |
| 4 | **Production has permissions that the repository does not give:** `anon` holds INSERT, UPDATE and DELETE table privileges on 16 tables (`cities, homepage_banners, homepage_featured_items, homepage_sections, package_images, packages, photographer_phones, photographer_services, photographers, portfolio_images, portfolio_segments, service_reviews, services, smartphone_brands, smartphone_models, states`), `authenticated` has write privileges on the view `package_rank_signals`, and `anon` can execute 25 internal functions (trigger and guard helpers). This existed **before** this work (same counts in the backup). Row-level security is on for all tables and the policy set is identical to the tested local one, whose tests show `anon` cannot write, so these privileges do not give access today. They are missing defence in depth | Medium (existing) | [P][V]. A separate, approved hardening migration (REVOKE statements) would fix it; not part of this deploy |
| 5 | An extra function `public.rls_auto_enable()` exists only in production (a Supabase dashboard helper that turns on row-level security for new tables). Harmless | Info | [P] |
| 6 | The repository is **public** and already contains 18 audit and report files (security audit, database audit, launch readiness). Adding 8 more with details of weaknesses, backup state and file locations raises exposure | Medium | [V] |
| 7 | `main` is not protected and deploys on push: anything pushed to `main` goes live, with or without green CI. CI on the current `main` is red | High | [P] |
| 8 | No uptime monitor is known; streamed pages answer HTTP 200 with an error page on a database timeout, so only `/api/health` can be monitored. Supabase platform backups and point-in-time recovery are off (the encrypted logical backup of 2026-12-15 is the only recovery point) | High | [H][P] |
| 9 | Load: above about 25 concurrent uncached visitors one server process times out (load test, before the 30 s change). Cloudflare caching of the home page is active; listing and profile pages were not served from the edge in the one request tried | Medium | [R][P] |
| 10 | Production environment variables consistency: **not checkable** with the available access (see section 4) | n/a | [X] |

**Anything that could break the live application with this deploy:** I found nothing in the code or database. The risks are operational: the build uses production variables I cannot see; a push to `main` deploys immediately; the CI is red; copy-package against real R2 is untested; Cloudflare may serve old HTML for up to its TTL after the deploy.

## 6. Required fixes before deployment

**Must fix (these block a GO)**

1. **Remove the secret-scan finding.** In `scripts/test-rank-app.mjs` line 21, generate the test password at run time (for example from `crypto.randomUUID()`) instead of a literal, then re-run `gitleaks` on the final tree. Otherwise the CI `secrets` job fails.
2. **Decide `vercel.json`.** Option A (recommended for this deploy): leave it untracked and change nothing, so the live behaviour stays as it is (Mumbai). Option B: track it (`!/vercel.json` in `.gitignore`) after you confirm the intended region in the Vercel project settings; if you choose Tokyo (`hnd1`) it changes the function region. Tracking the file with a region that differs from the dashboard changes live behaviour on the next deploy.
3. **Keep the new `PP_IN_*` reports out of the commit** (8 files plus this one), or make the repository private first. The same applies to the 18 already committed; making the repository private is your decision.
4. **Use a pull request, not a push to `main`.** Push a branch, let CI and a Vercel preview run, and merge only when CI is green. Strongly recommended: protect `main` and require the CI jobs (you have admin rights; I changed nothing).

**Must confirm by you (I cannot see these)**

5. In the Vercel project: Production variables are all set (list in section 4); `DATABASE_URL` is the pooler on port 6543 and points at PP.IN; the Production branch is `main`; the region setting is as intended.
6. The SendPulse password has been rotated and Supabase Auth SMTP uses the new one.

**Strongly recommended**

7. Run `scripts/test-r2-live.mjs` on a separate R2 test bucket before relying on "copy package" in production.
8. Commit your own edits (`next.config.ts`, `src/db/index.ts`) as a separate commit so they can be reverted alone.
9. Turn on Supabase daily backups and point-in-time recovery; add an uptime monitor on `/api/health`.
10. After the deploy, purge Cloudflare (or confirm purge-on-publish works) so visitors do not see old HTML.

## 7. Exact files that would be committed

Nothing was staged. This is the list I recommend, by explicit path (never `git add -A`, which would also pick up the reports).

**Commit A: your own build and connection edits (separate, optional split)**
- `next.config.ts`
- `src/db/index.ts`

**Commit B: application code, migrations and docs (the release)**
- Modified: `docs/RANKING_ENGINE.md`; `src/proxy.ts`; `src/app/sitemap.ts`; `src/app/(site)/phone-photographers/p/[slug]/actions.ts`; `src/app/admin/actions.ts`; `src/app/admin/blog/page.tsx`; `src/app/admin/categorisation/page.tsx`; `src/app/admin/contact/page.tsx`; `src/app/admin/homepage/page.tsx`; `src/app/admin/landing-pages/page.tsx`; `src/app/admin/packages/page.tsx`; `src/app/admin/page-details/page.tsx`; `src/app/admin/photographers/page.tsx`; `src/app/admin/ranking/page.tsx`; `src/app/admin/service-count/page.tsx`; `src/app/photographer/(panel)/actions.ts`; `src/app/photographer/(panel)/reviews/page.tsx`; `src/components/FiltersBar.tsx`; `src/components/Listing.tsx`; `src/components/Reviews.tsx`; `src/components/SearchFilters.tsx`; `src/db/schema/packages.ts`; `src/db/schema/portfolio_images.ts`; `src/db/schema/service_reviews.ts`; `src/lib/admin-data.ts`; `src/lib/cache-tags.ts`; `src/lib/invalidate.ts`; `src/lib/photographer.ts`; `src/lib/public.ts`; `src/lib/ranking.ts`; `src/lib/resolve.ts`; `src/lib/sitemap-data.ts`
- New: `src/components/PhotographerPicker.tsx`; `src/components/ReviewItem.tsx`; `src/components/ReviewList.tsx`; `src/lib/offers.ts`; `src/lib/page-window.ts`; `src/lib/route-memo.ts`
- New: `supabase/migrations/0056_rls_policy_performance.sql`, `0057_list_indexes_rank_triggers.sql`, `0058_rank_queue_review_pages.sql`, `0059_rank_min_interval.sql`
- New: `supabase/rollback/0056_0057_rollback.sql`, `0056_0058_prod_precheck.sql`, `0058_rollback.sql`, `0059_rollback.sql`

**Commit C: tests and tools (CI runs several of them)**
- Modified: `scripts/r2-stub.cjs`, `test-cache.mjs`, `test-cms-browser.mjs`, `test-database.mjs`, `test-forms.mjs`, `test-portals-browser.mjs`, `test-pricing.mjs`, `test-public.mjs`, `test-ranking.sql`, `test-reviews-browser.mjs`, `test-reviews.mjs`, `test-rls.mjs`, `test-seo.mjs`, `test-uploads.mjs`
- New: `scripts/load-test.mjs`, `test-pagination.mjs`, `test-r2-live.mjs`, `test-rank-app.mjs` (after fix 1), `test-rank-queue.mjs`

**Do not commit:** `PP_IN_COMPLETE_DATABASE_PERFORMANCE_AUDIT.md`, `PP_IN_CURRENT_PROJECT_STATUS.md`, `PP_IN_DATABASE_FINAL_SIGNOFF.md`, `PP_IN_DATABASE_INDEX_RECOMMENDATIONS.md`, `PP_IN_DATABASE_OPTIMISATION_IMPLEMENTATION_REPORT.md`, `PP_IN_MIGRATION_READINESS_REVIEW.md`, `PP_IN_PRODUCTION_PREFLIGHT.md`, `PP_IN_SLOW_QUERY_ANALYSIS.md`, this report, and every ignored scratch file.

## 8. Exact deployment sequence

Each step that writes to Git or deploys needs your explicit approval at the time.

1. **Fix** items 1 to 3 of section 6; re-run `tsc`, ESLint, the build, the database suites and `gitleaks` on the final tree; confirm items 5 and 6 yourself.
2. **Create a branch** from `main` (for example `release/db-optimisation`); stage the files in section 7 by explicit path; commit (B, then C; A if you split); **do not push to `main`**.
3. **Push the branch.** CI starts. Vercel builds a **Preview** (may need Preview variables). Open a pull request.
4. **CI must be green** (verify, secrets, image). Look at the Preview: `/`, `/search`, a profile, `/admin` after sign-in.
5. **Quiet hour.** Merge the pull request into `main`. Vercel builds and deploys production automatically.
6. **Watch the build** in the Vercel dashboard (you have access, I do not). If the build fails, nothing changes for visitors: Vercel keeps the previous deployment live.
7. **Post-deploy checks:** `/api/health` 200; home, search, one listing and one profile 200 without an error page; sign in as admin, photographer and reviewer; one price change and one review show a new order within about a minute; `select count(*) from app_private.rank_queue` returns to 0; cron jobs `process-package-rank`, `prune-cron-history`, `refresh-package-rank` active; row counts 24 / 74 / 1 / 17 / 29 unchanged; one image upload and one package copy against real R2.
8. **Purge Cloudflare** (or confirm automatic purge) and re-check the home page.
9. Keep an eye on Sentry and the Vercel logs for an hour.

## 9. Rollback procedure

**Code (no database change needed):** the old and the new code both work with the migrated database.

1. **Fastest:** Vercel dashboard, Deployments, open the previous Production deployment (commit `91a7cbd`), and promote it ("Instant Rollback"). It does not rebuild. This needs access to the Vercel project; the CLI on this PC cannot reach it.
2. **Git:** `git revert` the merge commit on `main` and push (via a pull request); Vercel deploys the reverted code in a few minutes.
3. After either, purge Cloudflare and rerun the post-deploy checks.

**Database (only if a migration itself is at fault, not expected):** `supabase/rollback/0059_rollback.sql`, then `0058_rollback.sql`, then `0056_0057_rollback.sql`, applied through a revert migration or the dashboard SQL editor, with the previous code live first (the 0059 and 0058 rollbacks restore functions the old code expects). Worst case: restore from the encrypted logical backup `C:\Users\shubi\PP-In-Backups\pp-prod-2026-12-15\`, which predates the migrations and loses writes made after it. The 0059 rollback was not rehearsed on a production copy.

## 10. Final decision

**CONDITIONAL GO.** Safe to deploy once fixes 1 to 4 in section 6 are done and you have confirmed items 5 and 6. Without them: **NO-GO** for pushing straight to `main` (red CI, a finding that fails the secret scan, and no gate before production).
