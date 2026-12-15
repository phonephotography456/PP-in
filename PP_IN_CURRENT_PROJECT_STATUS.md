# PP.In: current project status

Date: 2026-12-15 (inspection at about 11:40 IST). Written for: you, the PP.In owner, before planning the remaining pre-launch work.

This is an inspection report. No file was changed except this one. Nothing was staged, committed, pushed, deployed or migrated, and no production system was contacted in this pass.

**How to read the evidence tags**

- **[V]** Verified in this inspection (a command was run now, or a file was read now).
- **[R]** Result I observed earlier in the same working session (2026-12-14). Real output, but not rerun today, and in some cases the code changed afterwards. The caveat is stated.
- **[H]** Historical: taken from an earlier written report. Not re-checked, may be out of date.
- **[A]** Assumption or estimate.

## 1. Overall project status

### Where we are

The application is built and running locally. Six audit-and-fix phases are written up, plus a public-caching phase and two database-optimisation passes. **The code work is mostly done locally and entirely uncommitted. Nothing from Phases 2 to 6 or from the database work is deployed or in production, and production could not be inspected.** [H][V]

### Phases

| Phase | What it covers | Status | Evidence |
|---|---|---|---|
| 1 Discovery and architecture audit | Codebase, architecture | Complete | Reports dated 2026-11-30 and 12-08 [H] |
| 2 Performance (backend, frontend) | Query and page performance | Code complete, locally verified | Phase 2 reports, 12-08 [H] |
| 3 Security | Auth, CSRF, headers, rate limits | Code complete. Phase 3 report says not ready for production until its items 1 to 3 are done | Report, 12-08 [H]; `test-security` 37 pass [R] |
| 4 Database | Schema, RLS, migrations | Code complete. Migrations through 0055 are in production (pushed 2026-12-12 with your approval, per project notes) [H]. 0056 to 0059 exist locally only [V] | Section 2 |
| 5 Operations and infrastructure | Docker, CI, runbook, monitoring | Code and documents complete; hosting, backups, restore, monitoring open | Report 12-08 [H], `docs/OPERATIONS.md` [V] |
| 6 End-to-end and launch readiness | Final verification | Done 12-09 with verdict **NO-GO** | Report [H] |
| Public caching and Cloudflare | Cache headers, tags, edge rules | App side done. Cloudflare rules written and **marked "prepared, not applied"** on 12-09 | `PP_IN_CLOUDFLARE_CACHE_CONFIGURATION.md` [H] |
| Database optimisation pass 1 and 2 | RLS cost, indexes, queue, pagination, load test | Local work complete except the open items in section 2 | Sign-off, section 2 |

**Partially complete:** the 30-second ranking change (D6) is built and tested in the database but not finished end to end (section 2). Phase 5 and the Cloudflare work are complete only as code and documents.

**Pending:** every production step (access, backup, migrations 0056 to 0059, deploy, Cloudflare rules, monitoring, SMTP rotation, real R2 test), CI on GitHub, and committing the work.

### Launch readiness

**NOT READY.** The last written verdict (Phase 6, 2026-12-09) was NO-GO, and the database sign-off says production is NO-GO. Nothing since has closed the production gates (section 6). [H][V]

## 2. Latest database optimisation work

### 30-second ranking batching (D6)

| Item | Status | Evidence |
|---|---|---|
| Migration `0059_rank_min_interval.sql` written | Done | File exists, written 12-14 21:27 [V] |
| Applied to the local development database | Done | Local history ends 0059, cron schedule is `30 seconds` [V] |
| Applied to production | **No** | Production last known at 0055 [H]. Not contactable [V] |
| At most one run per 30 s; queued writes coalesced | Verified in the database | `test-database` interval check passed; benchmark: run starts never closer than 30 s [R] |
| Formula and order unchanged | Verified | Stored order equals a direct recompute in every run [R] |
| Queue, advisory lock, retry, pg_cron fallback kept | Verified | Lock now `pg_try_advisory_xact_lock`; cron calls `process_package_rank_cron()`, which waits out the interval [R] |
| No change lost, including during a run | Verified | 142 writes in 120 s, all covered; 213 writes with an injected failure, all covered [R] |
| Admin ranking-rule changes stay immediate | Verified | `test-database` check: rule change ranks a new package at once [R] |
| Failed run keeps the queue and is retried at once | Verified | `test-database` and the failure benchmark [R] |
| Maximum delay recorded | Measured | Normal operation max 33.9 s; during a 40 s injected outage max 68.9 s [R] |

Benchmark (120 s of constant edits, one write per 0.5 s, 3,011 photographers and 18,078 packages, throwaway database, one machine) [R]:

| | Before (0058) | After (0059) |
|---|--:|--:|
| Full recalculations | 81 | 5 |
| Share of time spent recalculating | 99% | 11% |
| Average database CPU | 96% | 14% |
| New order p50 / p95 / max | 2.7 / 4.2 / 5.1 s | 17.2 / 31.2 / 33.9 s |

Failure run (160 s, recalculation broken from 40 s to 80 s): 104 failed attempts, 5 successful runs, no write lost, order correct afterwards. **Risk found:** during an outage every write retries once, so a long outage produces many failing attempts. [R]

### What is NOT done for D6

| Item | State |
|---|---|
| App-level ranking check (the app's own wait-and-retry after a write, in `src/lib/invalidate.ts`) | **Not run.** The code compiled, but the retry loop was never exercised in a running app. |
| Test suites rerun after 0059 | **Only `test-database` was rerun.** All other suites last ran before 0059 and before the `invalidate.ts` change. |
| Production build after the `invalidate.ts` change | **Not rerun.** The last build (12-14 21:10) is older than the change. |
| `test-reviews-browser` | Expects the queue to drain within 5 s after a review. With the 30 s rule a second review inside 30 s waits longer. **Expected to need an update; not rerun.** |
| `0059_rollback.sql` | Written, **never rehearsed**. |
| `pg_cron` `'30 seconds'` schedule in production | Unverified. It works in the local pg_cron; the production version is unknown. |
| `PP_IN_DATABASE_FINAL_SIGNOFF.md` updated with D6 and D7 | **Not done.** It still lists D6 and D7 as open and does not mention 0059 [V]. File last written 12-14 21:37. |

### The 8 R2 test images (D7)

Deleted and verified (executed 2026-12-14 in this session) [R]:

- Before deleting, all 8 keys were matched against the bucket for key, size and time (8 of 8), and none was referenced anywhere in the local database.
- Each of the eight keys was deleted one by one. No bucket-wide operation.
- Afterwards each key returned "absent" from R2 and 404 from the public URL. The bucket went from 190 to 182 objects, and nothing outside the eight was removed.
- The keys: `profile/451bf630-…/photo/a588a429-….webp`, `profile/451bf630-…/banner/84bb97d6-….webp`, `packages/451bf630-…/6f475a9a-…/83d63ad6-….webp`, `banners/53262839-….webp`, `packages/77524000-…/6a8670f7-…/a534c3e0-….webp`, `packages/77524000-…/e56e88d8-…/4c8e7220-….webp`, `packages/77524000-…/bba4ff7e-…/e15e09f2-….webp`, `packages/bcb0763e-…/8242fe2d-…/0fac915c-….webp`. The full keys are in `r2-delete.txt` in the scratchpad folder.
- Limit: "no application records reference them" is verified for the **local** database only. Production could not be queried, but these objects belong to local test accounts.

## 3. Code and Git status

All facts here are [V].

- **Branch:** `main`. **Latest commit:** `91a7cbd` "30", 2026-12-12. The remote is `origin` on GitHub. Whether the branch is ahead or behind the remote was not checked (that needs a fetch).
- **Working tree: not clean.** 48 modified files, 24 untracked files, 0 deleted, 0 staged, 0 stashes. All changes are uncommitted. `git diff --stat`: 917 insertions, 339 deletions in the tracked files.
- **Pre-existing changes of yours that must be preserved:** `next.config.ts` (build concurrency and retry settings) and `src/db/index.ts` (`connect_timeout` 5 to 10). Both are still modified and were not touched by my work.
- **Modified files (48):** `docs/RANKING_ENGINE.md`, `next.config.ts`, `src/db/index.ts`, three Drizzle schema files, 12 admin files, photographer panel actions and reviews page, `sitemap.ts`, `proxy.ts`, the filter and review components, eight `src/lib` files, the profile `actions.ts`, and 16 files under `scripts/` (test updates and `r2-stub.cjs`).
- **Untracked, new (24 files):** migrations `0056` to `0059`; `supabase/rollback/` (four files); `src/lib/{offers,page-window,route-memo}.ts`; `src/components/{PhotographerPicker,ReviewItem,ReviewList}.tsx`; `scripts/{load-test,test-pagination,test-r2-live,test-rank-queue}.mjs`; six `PP_IN_*` report files (this report makes seven).
- **Other:** `.github/workflows/ci.yml` and `deploy.yml` are now tracked (they were untracked on 12-09). About 70 scratch files at the repository root (`test_data*.sql`, `login*.json`, `cookies.txt`, `seed-credentials.local.json`, and others) are ignored by Git. They may contain credentials, so keep them out of any commit and consider deleting them.

## 4. Testing status

"Last run" is 2026-12-14 unless stated. Everything ran against the local database and a local production build, with R2 faked. **Many suites ran before the 0059 and `invalidate.ts` changes (the "Before 0059" column).**

| Suite | Result | Last run | Before 0059? |
|---|---|---|---|
| TypeScript (`tsc --noEmit`) | **Pass** (no errors) [R] | 12-14 about 22:00, after 0059 | No |
| ESLint | **Pass: 0 errors, 26 warnings** [V] | 12-15 now | No |
| Production build | **Pass** [R] | 12-14 21:10 | **Yes: stale** |
| `test-database` | **Pass** (all checks, incl. interval, failed run, cron wait) [R] | 12-14 about 22:00 | No |
| `test-rls` | Pass 200/200 [R] | 12-14 evening | Yes |
| `test-pricing` | Pass 23 [R] | 12-14 evening | Yes |
| `test-ranking.sql` | Pass [R] | 12-14 evening | Yes |
| `test-admin` | Pass 12 (2 checks skipped for lack of local data) [R] | 12-14 evening | Yes |
| `test-photographer` | Pass 46 [R] | 12-14 evening | Yes |
| `test-reviews` | Pass 41 [R] | 12-14 evening | Yes |
| `test-cms` | Pass 54 [R] | 12-14 evening | Yes |
| `test-security` (no app running) | Pass 37 [R] | 12-14 evening | Yes |
| `test-security` (app running) | Pass 60 [R] | 12-14, earlier session | Yes |
| `test-cache` | Pass 51 [R] | 12-14 evening | Yes |
| `test-pagination` | Pass [R] | 12-14 | Yes |
| `test-auth` | Pass 47 [R] | 12-14, earlier session | Yes. Not rerun after the owner-decision changes |
| `test-seo` | Pass 188; browser checks **skipped** (no browser path given) [R] | 12-14 evening | Yes |
| `test-public` | Pass 116 [R] | 12-14 evening | Yes |
| Browser: cache | Pass 9 [R] | 12-14 | Yes |
| Browser: reviews | Pass 34 [R] | 12-14 | Yes. **Likely needs an update** (section 2) |
| Browser: CMS | Pass 57 [R] | 12-14 | Yes |
| Browser: portals | Pass 49 [R] | 12-14 | Yes |
| Browser: forms | Pass 63 [R] | 12-14 | Yes. R2 faked |
| Browser: uploads | Pass 81 [R] | 12-14 | Yes. R2 faked |
| R2 rehearsal (`test-r2-live`, local storage) | Pass 10/10 [R] | 12-14 | No |
| Load test | Run, with findings (section 5) [R] | 12-14 | Yes |
| Ranking queue benchmark | Pass: normal, failure/recovery [R] | 12-14 | No |
| Real Cloudflare R2 | **Not run** | Never | n/a |
| GitHub CI | **Never run** as of 12-09 [H]. Not checked since | n/a | n/a |

Incidents during testing: on 12-14 a mistaken server start sent 8 test images to the real R2 bucket (now deleted). Test servers now start with invalid R2 keys as well as the fake. [R]

## 5. Performance and scalability

**Implemented** (details and register: sign-off): policy rewrite (0056); list indexes and narrower rank trigger (0057); rank queue, 30 s batching, paged reviews (0058, 0059); compact filter options, grouped coverage, two-step ranking queries, paginated admin lists, sitemap caching, review Load More; cache tags and edge-cache headers.

**Measured, locally, on synthetic data** [R]: search 4.34 s → 0.35 s; admin packages page 6.81 s → 0.02 s; filter options sent to the browser 4.5 MB → 149 KB; review submit write 2,100 ms → 4 ms; recalculation load 99% → 11% of time. At 60,078 packages: search 0.64 s, filter options 1.08 s, recompute 2.6 s.

**Concurrency limits (load test, one Windows machine running app, database and test together)** [R]:

- 5 concurrent visitors: p50 about 1 to 2 s per page, 0 timeouts in the control run.
- 25 or more concurrent uncached visitors: p50 3 to 11 s, p99 up to 28 s.
- One app process used about one CPU core, so throughput stayed near 4 pages per second. Application rendering, not the database, is the limit when the cache is cold. Constant ranking writes added 116 to 173% database CPU (before 0059).
- **Timeouts: yes.** 126 `public query timed out` events in the run with writes. The visitor then sees an error page with HTTP 200. Zero timeouts in the control run without writes.
- **Not measured:** production hardware, the real cache hit rate, the effect of Cloudflare caching, behaviour with several app instances, and the load test **after** 0059.

**Before launch:** rerun the load test with 0059 and a realistic (warm) cache; decide the number of app instances and connection pool size; confirm the Cloudflare cache rules actually serve public pages from the edge (this is the main protection against the timeouts); fix the "error page with HTTP 200" so uptime checks catch it (uptime monitoring must use `/api/health`, per Phase 6).

## 6. Production readiness

Nothing here was checked in production. Status below is the last known state.

| Item | Last known state | Evidence |
|---|---|---|
| Supabase production access | **Blocked.** The CLI is signed in to an account without access to PP.In project `fcevkkmtxcdrjrefeuqn`; 403 on 12-14, twice in this session | [R] |
| Production migrations | History matched local through **0055** after the 12-12 push. **0056 to 0059 not pushed**; dry run, pre-check and backup not done | [H][V] |
| Backup / PITR | **Unverified.** No plan, PITR state or restore test seen | [H] |
| Cloudflare | Site is behind Cloudflare (observed 12-09). Cache rules **prepared, not applied** as of 12-09; no later evidence | [H] |
| Vercel | Live site ran old commit `b96bb5d` on 12-09 (none of Phases 2 to 6). Deploys on push; `main` not branch-protected; project owner not established | [H] |
| Origin protection | **Not established.** No evidence that the origin only accepts Cloudflare traffic. Rate limiting behind two proxies needs testing (`TRUSTED_PROXY_HOPS`) | [H] |
| Real R2 testing | **Not done.** Local rehearsal passes; needs a separate test bucket | [R] |
| SMTP credential rotation | **Outstanding** per the runbook; not done as far as any record shows | [H] |
| Monitoring and alerts | Sentry alert fired once in testing; **no production event, no uptime monitor** as of 12-09; source maps not uploaded | [H] |
| Indexing | Live site sends `noindex` (by design until launch) | [H] |
| CI | `ci.yml` exists and is now tracked; no GitHub run recorded as of 12-09 | [H][V] |

## 7. Outstanding work

### Critical launch blockers

| Item | Why pending | Evidence to close it |
|---|---|---|
| Supabase access to PP.In | Wrong account in the CLI | `projects list` shows PP.In; `migration list --linked` works |
| Backup / PITR confirmed and a restore tested | Never verified | Plan and PITR window recorded; one restore into a separate project succeeds |
| Production matches the repository, then migrations 0056 to 0059 applied | Not pushed; pre-checks need access | Pre-check SQL output as expected; dry run lists exactly four files; row counts identical before and after |
| Deploy the code after the migrations | Live code is several phases behind; new code needs 0058 | Health check 200; admin, photographer and reviewer sign-in; one rank change shows within about 30 s |
| Review and commit the work on a branch, CI green on GitHub | All work uncommitted; CI never run | Pull request with passing CI; `main` protected |
| Uptime monitor on `/api/health` and one proven production alert | None exists | Test alert received |
| Rotate the SendPulse SMTP password | Outstanding in the runbook | New value in Supabase Auth; sign-up email arrives; old password refused |

### High priority before launch

| Item | Why | Evidence |
|---|---|---|
| Finish D6: app-level ranking check, rerun all suites and the build, update `reviews-browser`, rehearse the 0059 rollback, update the sign-off | Partly done (section 2) | All suites pass on the final code; sign-off lists D6 and D7 as closed |
| Apply and verify the Cloudflare cache rules; origin protection; `TRUSTED_PROXY_HOPS` | Prepared only | Public pages show edge hits; admin and search never cached; origin refuses direct traffic |
| Real R2 test on a separate test bucket | Never run | `test-r2-live.mjs` passes against the test bucket |
| Rerun the load test after 0059 on a warm cache, and size instances and the connection pool | Timeouts above 25 visitors | p95 target agreed and met; no timeouts |
| Vercel: confirm owner, turn off deploy-on-push or protect `main`, set production variables (`DATABASE_URL` pooler, `GTM_ID`, Sentry) | Open since 12-09 | Settings screen and a successful staged deploy |
| Confirm the production pg_cron version supports `'30 seconds'`; confirm which role the app's `DATABASE_URL` uses | Unverified | Result of the read-only pre-checks |
| Remove or secure the repository's root scratch files and the stale Git ref noted in Phase 6 | May hold credentials | Gitleaks clean on the final tree |

### Medium priority

- Error page that answers HTTP 200 when a database call times out (so monitors and crawlers see a failure).
- The retry storm during a long recalculation outage (one attempt per write).
- Cache stampede protection; Sentry source maps; R2 backup strategy decision; GitHub Actions deploy gate versus Vercel deploy-on-push.
- Deferred register items N10 to N14 and N17, N19 (sign-off).

### Optional, after launch

- Incremental ranking (recompute only the affected service).
- Sitemap split before 50,000 URLs; admin locations paging; deep-page keyset paging.
- A restricted database role for the app (N19).
- Consent banner decision; Google sign-in test credentials.

## 8. Final recommendation

**1. Percent complete: about 60% [A].** This is my estimate, not a measurement. I weighted the work as 60% for building and verifying the application locally and 40% for getting it safely into production and keeping it running. Local work I rate about 90 to 92%: all phases written up and tested, with D6 unfinished, nothing committed and the suites stale after 0059. Production and operations I rate about 15 to 20%: migrations up to 0055 are live, but access, backup, deploy, Cloudflare, monitoring, SMTP, real R2 and CI are open. 0.6 × 0.91 + 0.4 × 0.18 ≈ 0.62.

**2. Ready to deploy to production? No.** The database cannot be reached, backups are unverified, 0056 to 0059 are not applied, the live code is several phases behind, no monitor exists, the SMTP password is not rotated, and the load test showed timeouts above about 25 concurrent uncached visitors.

**3. Next five tasks, in order**

1. **Finish D6 locally:** run the app's ranking retry in a real app (cron paused), update the reviews browser test, rebuild, rerun every suite, rehearse the 0059 rollback, and update `PP_IN_DATABASE_FINAL_SIGNOFF.md`.
2. **Regain Supabase access** (sign out of the old account, log in as the PP.In owner), then do read-only checks only: migration history, pre-check SQL, backup and PITR.
3. **Review the working tree and commit it to a branch** (you decide what goes in), open a pull request and get CI green.
4. **With a confirmed backup, push 0056 to 0059** (dry run first), then deploy the new code straight after, with a quiet-hour window.
5. **Close the edge and operations gaps:** apply and verify the Cloudflare rules and origin protection, add the uptime monitor, rotate the SMTP password, run the real R2 test on a test bucket, then rerun the load test.

**4. Must NOT do yet**

- Do not push migrations before access, a verified backup and a clean dry run.
- Do not deploy the new code before the migrations (it needs the 0058 function), and do not leave the live site on old code after migrating for long.
- Do not set `ALLOW_INDEXING=true` or remove `noindex` until launch.
- Do not apply the Cloudflare cache rules to production before testing them on a staging hostname.
- Do not run upload or form suites with real R2 keys in the environment.
- Do not commit the root scratch files, `.env*` files or `seed-credentials.local.json`.
- Do not reset, discard or `git clean` the working tree: it holds all of the uncommitted work, including your own edits to `next.config.ts` and `src/db/index.ts`.
- Do not delete anything else from the R2 bucket, and do not run any production operation without your approval.
