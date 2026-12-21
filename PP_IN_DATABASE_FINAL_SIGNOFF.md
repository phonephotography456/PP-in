# PP.In: database final sign-off

Date: 2026-12-15 (first written 2026-12-14; updated with the owner decisions, the 30-second ranking change D6, the R2 clean-up D7 and the application-level verification). Local work only. Nothing was deployed, committed, pushed or applied to production.

## Verdict

**Owner decisions 1 to 7: implemented and verified locally, including through the running app (sections 2 and 13).**
**Load: not proven ready for heavy concurrent traffic.** Above about 25 concurrent uncached visitors on one app process, pages time out (N16). The load test predates 0059; its database-load finding (N15) is fixed.
**Production: NO-GO until the blockers in section 8 are cleared.** This is not a statement that the database is fully optimised; section 5 lists where it stops scaling.

**Environment.** Local Supabase, PostgreSQL 17.12 (the brief says 16; the production version has not been read), Windows, one machine. Benchmarks ran on throwaway copies of the local database with synthetic data: **base** 3,011 photographers, 18,078 packages, 90,092 portfolio images, 69,214 reviews, 120,000 contact leads, 1,000 blog posts; **large** 10,011 photographers, 60,078 packages, 300,092 images, 230,566 reviews, 400,000 leads, 3,000 posts. Each function ran the real application code under the same database role as the app, with Next.js caching stubbed out (every call is a cache miss).

**These are synthetic local measurements, not production measurements.** Production could not be accessed: the Supabase CLI is logged into an account without access to the PP.In project. Production holds far less data, so time saved there today is much smaller.

## 1. Issue register

Status values: **FV** fixed and verified · **FNV** fixed, not fully verified · **DEF** deferred with justification · **BLK** blocked by external access · **OWN** requires owner decision.

| ID | Sev | Finding | Root cause | Workflow / query | Fix | Status | Evidence (base size) | Remaining risk |
|---|---|---|---|---|---|---|---|---|
| P1 | Critical | Policies ran a function per row, for anonymous visitors too | Owner/admin policies applied to PUBLIC | Every query | 0056 | FV | 200 RLS checks; 18,840-probe old/new comparison, 0 differences; search 4.3 s → 0.23 s | None known |
| P2 | Critical | Category-limit function per row with no limit set | Unconditional call | Public packages and services | 0056 | FV | RLS limit tests | Still per row once any limit is set (not benchmarked) |
| P3 | High | Showcase built cards for every match | Join before narrowing | Homepage | Ids first | FV | 4.2 s → 36 ms; identical output | |
| P4 | High | Admin badges tested every photographer | Per-row EXISTS | Every admin page | Build from pending rows | FV | 4.0 s → 91 ms | Grows with pending queue |
| P5 | High | Admin lists sorted whole tables | No matching index | Packages, portfolio, reviews | 0057 | FV | 6.8 s → 9 ms; 5.6 s → 27 ms | Deep pages use OFFSET (page 500: 142 ms) |
| P6 | High | Ranking subquery per photographer before LIMIT | Correlated subquery | Photographer listing | One grouped join | FV | 1.7 s → 43 ms | |
| P7 | Medium | Second full query for totals | Separate COUNT | Search, listing | `count(*) over ()` | FV | 7 → 6 statements | |
| P8 | Medium | A reply recomputed all ranks | Trigger on any update | Photographer reply | Column list (0057) | FV | 2,591 → 20 ms | |
| P9 | Medium | Unwrapped `is_admin()` | Per row | Four tables | 0056 | FV | RLS tests | |
| P10 | High | Filter options 4.5 MB to the browser | One row per package and phone model | Homepage, search, service, landing filters | Group by service, city, level, price class (`lib/offers.ts`) | FV | 4,523,140 → 148,906 bytes; 360 selections against the old algorithm, 0 mismatches | DB cost 0.36 s uncached (1.0 s large); response still grows with cities × services |
| P11 | High | Rank recompute inside every write under a global lock | Statement triggers recompute all | Review, price change, category | Queue + app `after()` + pg_cron (0058) | FV locally | Insert 2,100 → 4 ms; 120 concurrent writes, final order equals direct recompute; write during a run kept; failed run retried; app drains queue with cron paused | Production cron and app role not verified. See section 6 |
| P12 | Medium | Admin lists without pagination | Unbounded selects | Blog, landing, contact, categorisation, service count, page details, placements, pickers | Server-side pages; searchable photographer picker | FV | Page-by-page totals equal table counts; browser checks | Offset paging |
| P13 | High | Silent caps of 1,000 rows | `.limit(1000)` | Categorisation, service count | Pagination | FV | Old returned 1,000 of 3,011 and 2,773 | |
| P14 | Low | Every page number rendered | Full range | Public listings | Window with ellipses | FV (unit test) | `test-pagination` | Not clicked through in a browser with many pages |
| P15 | Low | Sitemap rebuilt per request | Not cached | `/sitemap.xml` | Cached with tags, 1 h | FV | SEO and CMS browser suites | Edits made directly in the database show after up to 1 h |
| N1 | High | Categorisation always showed 0 services | ORM dropped the table name in a subquery | Admin categorisation | Qualified column | FV | Old 0, true 2, new 2 | |
| N2 | Medium | Service count "Last updated" ignored package edits | Same | Admin service count | Qualified column | FV | Matches database maximum | |
| N3 | Medium | Package copy held a transaction open during file copies | R2 calls inside transaction | Copy package | Copy files first, then write | FV | New success and refusal tests (stubbed storage) | A crash between copy and write leaves files for `r2-orphans.mjs` |
| N4 | Low | Photographer's reviews capped at 500 | SQL LIMIT | Panel reviews | Paged function (0058) | FV | RLS paging tests | Code needs 0058 first |
| N5 | Low | Sponsored placements capped at 100; portfolio detail at 300 | LIMIT | Admin ranking, photographer detail | Paginated; limit removed | FV | Code review | |
| N6 | Low | Public profile shows 50 newest reviews without saying so | LIMIT | Profile | Newest 50 shown, then "Load more", 20 per request, keyed on time and id | FV | Browser: 75 reviews with tied timestamps, 50 + 20 + 5, each once | |
| N7 | Medium | Admin ranking took 4.9 s at large size | Signals view re-aggregated per row | Admin ranking | One query for the 20 ratings | FV | 434 → 124 ms; 4.9 s → 0.75 s large; identical output | Still grows with reviews |
| N8 | Low | Coverage shipped 8,300 rows to group in JavaScript | App-side aggregation | Location and service pages | Grouping sets | FV | 1,299 → 97 rows; identical output | |
| N9 | Low | `og` not a reserved landing slug | Missing entry | CMS | Added | FV | `test-cms` | |
| N10 | Low | `MaxListenersExceededWarning` | Not determined | Page requests | None | DEF | 0 occurrences in about 60 traced requests, with and without Sentry | Original stack not captured. The message concerns HTTP responses, not database connections |
| N11 | Low | Admin locations page lists every city | No pagination | Admin locations | None | DEF | Master data, 85 rows | Revisit at thousands of cities |
| N12 | Low | Sitemap has a 50,000 URL ceiling | One file | SEO | None | DEF | About 13,000 rows at large size | Split the sitemap before then |
| N13 | Low | Blog editor errors in `next dev` ("uncached data during prerendering") | Not investigated | Admin blog editor, development only | None | DEF | Seen while running the CMS suite against the dev server; file unchanged; production build passes | Developer experience |
| N14 | Low | Drizzle index declarations may differ from SQL in NULLS order | Declaration syntax | Schema tooling | None | DEF | Migrations are hand written | Only if `drizzle-kit generate` is used |
| N15 | High | Every batch of ranking writes recomputed all ranks | Full recompute by design | Price change, review, category | 0059: at most one run per 30 s, writes coalesced | FV | 120 s of constant edits: 81 runs → 5, recompute time 99% → 11%, database CPU 96% → 14%; section 13 | Order lags a write by up to about 35 s (normal) or 65 s (database job path) |
| N16 | High | Public pages time out under concurrent uncached traffic | One Node process uses about one core to render; 5 database connections; 8 s query deadline | Profile, search, listing | None | DEF | 126 `public query timed out` in the 5/25/50 run with writes; 0 in the 5/25 run without writes. The visitor gets an error page with HTTP 200 | Not measured on production hardware. More app instances and fewer writes per minute are the first levers |
| N17 | Low | A timeout during prerender logs a second error, `new Date()` | `lib/log.ts` reads the clock while rendering | Error logging | None | DEF | Seen in the load-test server log | Log noise only |
| N18 | Medium | 8 test images written to the real R2 bucket | The test server was started through `node_modules/.bin/next`; the fake-storage preload did not apply | Portals, forms, uploads browser suites | Test servers now start with `npx next start`, the fake and invalid R2 keys | FV | All 8 keys matched on key, size and time, none referenced locally, each deleted one by one; all absent afterwards, bucket 190 → 182, nothing else removed (section 13) | None |
| N19 | Medium | The app's one database connection has broad rights | It reads `auth.users`, and writes leads, messages and rate limits without switching role | All requests | None | DEF | Section 11 | A restricted app role is a separate piece of work |
| N20 | Medium | After a failed recalculation the app does not run it again itself | The app only waits 65 s and expires its cache tags again; the database job does the retry | Ranking | None | DEF | Application-level test: recovery came from the database job within 75 s and the app's second expiry showed the new order after 102 s | If pg_cron is not running, a failed run stays queued until the next write or a manual call. Cron job state is part of the production checks |
| N21 | Low | During a recalculation outage every write makes one failing attempt | A failed run does not use up the interval | Ranking | None | DEF | 104 failed attempts in a 40 s outage with 0.4 writes per second | Log noise and database load only while the outage lasts |
| N22 | Medium | The 30-second database job needs pg_cron 1.5 or later | Schedule `'30 seconds'` | Ranking | None | DEF | Works locally | Production pg_cron version unverified; if unsupported, 0059 fails at its last statement and rolls back, leaving 0058 in place |
| E1 | High | Production history, policies, sizes, backup unverified | CLI account | Release | None possible | BLK | 403 | Section 8 |
| E2 | Medium | Cloudflare R2 behaviour not verified | No test bucket available | Upload, copy, read, delete | Safe script `scripts/test-r2-live.mjs` | BLK | 10/10 against the local Supabase S3 API through the app's `r2.ts`; 81 upload and 63 form checks on the fake storage | Run against a separate R2 test bucket (section 12) |

## 2. Owner decisions

| ID | Decision | What was done | Verification |
|---|---|---|---|
| D1 | Asynchronous ranking accepted | Formula unchanged. Queue row in the write's transaction, one locked run for all queued writes, pg_cron retry. New: the app expires the affected pages again after every run, and once more after 65 s if its run failed | Database 21/21; queue empty and order equal to a direct recompute after load |
| D2 | Admin Reviews defaults to All | One line | Browser |
| D3 | New pages visible at once, or negative memory of at most 10 s | Immediate invalidation cannot be guaranteed across instances, so "not found" is now remembered for 10 s (found: 60 s). Also covers a newly published service on a profile | Unit (`test-cache`) and browser (publish after a 404) |
| D4 | Sitemap: 1 h for direct database edits | No code change: every app write already expires a sitemap tag | New check in `test-cache` |
| D5 | Newest 50, then Load More | Server action, 20 per request, approved photographers and reviews only | Browser |

With more than one app instance, Next's cache tags are per instance unless the host or a shared cache handler spreads them. This was already so before this work.

| D6 | Minimum 30 s between full recalculations | Migration 0059 (section 14). Queue, advisory lock, retry and database-job fallback kept; formula and order unchanged; admin rule changes stay immediate | Section 13: database checks, benchmark, failure run, app-level run, all passed |
| D7 | Delete the 8 R2 test images | Deleted exactly those 8 keys, verified first and afterwards | Section 13 |

**Nothing is open for you from D1 to D7.** Remaining items are in section 3.

## 3. Unresolved

E1 and E2; N10 to N14, N16, N17 and N19 to N22. Also not done: cache stampede protection (none exists beyond Next's own), Cloudflare cache rule not checked, no load test on production-like hardware.

## 4. Security verification

- `test-rls`: 200 checks (the original 122 plus rejected, inactive and profile-less photographers, cross-photographer child rows, owner delete clean-up, contact leads and messages, site settings, team, sponsored placements, ranking rules, package rank, category limits, rank job and queue access, paged reviews).
- Old against new policies (0056): 18,840 probes, 0 differences. Two edge cases differ: a photographer can now read back their own pending profile on insert; changing own `user_id` is refused by RLS as well as by the guard trigger.
- New functions: `SECURITY DEFINER` with empty `search_path`; `process_package_rank` is not executable by `anon` or `authenticated`; `app_private.rank_queue` is not reachable by them.
- The new picker action checks the admin itself; search text is parameterised and wildcards are escaped.

## 5. Scaling limits (large size: 60,078 packages)

| Operation | Uncached time |
|---|--:|
| Public search, all packages | 0.64 s (page 200: 0.70 s) |
| Filter options | 1.08 s, 288 KB |
| Coverage (all locations) | 0.61 s |
| Sitemap build | 0.80 s, 1.6 MB |
| Admin ranking | 0.75 s |
| Full rank recompute (background) | 2.6 s |

Public search ranks every match on each cache miss; that is the next structural limit. Most public reads are cached.

## 6. Ranking consistency

Formula and order are unchanged. A write adds a queue row in its own transaction, so no rank change can be lost. A recalculation starts at most every 30 s (0059) and covers every row queued before it starts; a row committed while it runs stays for the next run. The app calls the job right after the response; if the interval has not passed it waits and calls again (up to three times), and expires the affected pages again once the ranks are current. If the run fails, the queue and the interval are unchanged, the app expires its pages again after 65 s, and the database job (every 30 s, waiting out the interval itself) retries. Concurrent runs are serialised by an advisory lock that is tried, not waited for, so a caller never holds a connection while another run works. Without an active cron job, triggers recompute inside the write as before. Admin rule changes are still immediate.

**Longest expected delay between a write and the new order:** about 30 s plus one run (2 to 5 s) when the app completes the request; about 30 s (tick) plus up to 30 s (waiting out the interval) plus one run (about 65 s) when only the database job does it; while recalculation is broken, until it is repaired plus one job tick. Measured: normal 33.9 s maximum, injected 40 s outage 68.9 s maximum. Cached pages show the new order after the app's second expiry (about 65 s after a failed run).

## 7. Files and migrations

**Migration 0059** and `supabase/rollback/0059_rollback.sql`; new tests `scripts/{test-rank-queue,test-rank-app}.mjs`; `scripts/test-ranking.sql` and `test-reviews-browser.mjs` updated for the interval. **Added with the owner decisions:** `src/lib/route-memo.ts`, `src/proxy.ts`, `src/lib/invalidate.ts`, `src/lib/public.ts`, `src/components/{Reviews,ReviewItem,ReviewList}.tsx`, profile `actions.ts`, admin photographers page, `scripts/{load-test,test-r2-live}.mjs`, updates to `test-{cache,database,cms-browser,reviews-browser}.mjs`.

**Migrations:** `0056_rls_policy_performance.sql`, `0057_list_indexes_rank_triggers.sql`, `0058_rank_queue_review_pages.sql`, `0059_rank_min_interval.sql`. All four are applied to the local development database only.
**Rollback and pre-check:** `supabase/rollback/0056_0057_rollback.sql`, `0058_rollback.sql`, `0059_rollback.sql`, `0056_0058_prod_precheck.sql`.
**Application:** `src/lib/{public,ranking,admin-data,photographer,invalidate,cache-tags,sitemap-data,resolve}.ts`, new `src/lib/{offers,page-window}.ts`, new `src/components/PhotographerPicker.tsx`, `src/components/{SearchFilters,FiltersBar,Listing,Reviews}.tsx`, admin pages (blog, landing pages, contact, categorisation, service count, packages, photographers, homepage, ranking, page details) and `admin/actions.ts`, photographer actions and reviews page, `sitemap.ts`, three Drizzle schema files, `docs/RANKING_ENGINE.md`.
**Tests:** `scripts/test-*` (see below), new `scripts/test-pagination.mjs`, `scripts/r2-stub.cjs` extended.
`next.config.ts` and `src/db/index.ts` were **not** changed by this work; your uncommitted edits remain.

## 8. Production requirements and next steps

Blockers: CLI access; migration history, policy fingerprint, object owners, table sizes; backup / point-in-time recovery status.

1. `npx supabase login` with the PP.In account.
2. `npx supabase migration list --linked`; run `supabase/rollback/0056_0058_prod_precheck.sql`; `npx supabase db push --linked --dry-run` (expect exactly 0056, 0057, 0058, 0059); check backups.
3. Confirm which role the production `DATABASE_URL` uses (section 11). `postgres` is what the code is built and tested for.
4. Take a logical dump, stored outside the repository.
5. **Push the migrations first, then deploy the code straight after.** The new code needs `my_photographer_reviews_page` from 0058. Between the two, old code with 0058 may cache a page with the old order for up to its normal lifetime.
6. After deploy: `select jobname, active from cron.job;`, `select count(*) from app_private.rank_queue;` (should return to 0), submit a price change, sign in as admin and photographer, upload one image and copy one package (real R2).

Pre-check expectations are the same as in `PP_IN_MIGRATION_READINESS_REVIEW.md` section 8, plus row 15 (`pg_cron` installed) `true` and row 16 (0058 objects already present) `0`.

**Rollback.** 0059: deploy the previous application code, then `0059_rollback.sql` (back to 0058 behaviour; not rehearsed against a production copy). 0058: deploy the previous code, then run `0058_rollback.sql`. 0057/0056: `0056_0057_rollback.sql`. `supabase db query -f` cannot run multi-statement files: use a new revert migration (preferred) or the Dashboard SQL editor, then repair the history. Both rollbacks restored the previous catalog exactly in rehearsal.

Locking: 0056 takes brief exclusive locks on 25 tables; 0058 briefly blocks writes to `packages`, `photographers` and `service_reviews`. Push at a quiet hour.

## 9. Test results (final code, 2026-12-15 local, production build, fake storage with invalid R2 keys)

| Suite | Result | Note |
|---|---|---|
| `tsc`, `eslint`, fresh `next build` | pass; 0 errors, 27 warnings; pass | |
| `test-database` | 27 / 27 | includes the interval, failed run, retry, admin rule and cron wait |
| `test-ranking.sql` | pass | updated: it must allow a run first (interval) |
| `test-pricing` | 23 / 23 | |
| `test-rls` | 200 / 200 | |
| `test-reviews`, `test-photographer` | 41, 46 pass | |
| `test-cache` (with the app running) | 98 pass, 1 skip | skip: no published blog post in the local database |
| `test-security` with app running | 77 / 77 | |
| `test-pagination` | pass | |
| **`test-rank-app` (new, running app)** | **23 / 23** | section 13 |
| **`test-rank-queue` (new, throwaway database)** | normal run and failure run pass | section 13 |
| Browser: reviews | 34 / 34 | queue-drain expectation changed from 5 s to 40 s (interval) |
| Browser: cache, CMS, portals | 9, 57, 49 pass | |
| Browser: uploads | 81 / 81 | fake storage |
| Browser: forms | 63 / 63 | fake storage |
| Not rerun (unaffected by this change) | `test-admin`, `test-cms`, `test-seo`, `test-public`, `test-auth`, `test-pagination` browser parts | Last results on 2026-12-14: 12, 54, 188, 116, 47 |

One test check was corrected: the CMS "adjusted view is noindex" check read the page's meta tags right after an in-browser navigation, before the new ones arrived. It now asks the server, which answers `noindex`.

## 10. Load test

**Setup.** One Windows machine ran the load generator, one production app process (`next start`) and PostgreSQL together, on a throwaway database with 3,011 photographers and 18,078 packages. Random search filters, 60 cities and 1,500 profiles, so most requests miss the cache. These numbers are not a production capacity figure.

Mix: profiles 30%, city listings 25%, public search 20%, filtered package search 15%, admin pages 10%. Separate writers changed prices and added reviews, about one write per 2 s per 5 visitors.

Latency in ms (p50 / p95 / p99), 60 s per stage, with ranking writes:

| Scenario | 5 concurrent | 25 concurrent | 50 concurrent |
|---|---|---|---|
| Public search | 1203 / 2395 / 2675 | 3718 / 6360 / 6721 | 6343 / 12256 / 14612 |
| Filtered package search | 1105 / 3401 / 3597 | 6006 / 6870 / 6883 | 9956 / 13476 / 14387 |
| City listing | 2015 / 3665 / 6081 | 10012 / 17822 / 19867 | 14789 / 25988 / 28512 |
| Photographer profile | 2162 / 3938 / 4272 | 10293 / 13808 / 15191 | 12280 / 23215 / 26371 |
| Admin pages | 1159 / 3289 / 3289 | 5368 / 7106 / 7106 | 16354 / 25216 / 25409 |
| Price or review write | 18 / 59 / 127 | 31 / 119 / 192 | 61 / 1966 / 2669 |
| Write until new order | 2529 / 2976 / 3440 | 10600 / 12298 / 12317 | 4697 / 5692 / 5699 |
| Peak connections (active) | 11 (4) | 15 (11) | 16 (14) |
| Peak lock waits, deadlocks | 0, 0 | 4, 0 | 5, 0 |
| App CPU cores, memory | 0.89, 672 MB | 0.91, 727 MB | 1.04, 1,103 MB |
| Database CPU (one sample) | 173% | 116% | 167% |

Connections include 7 used by the test itself. Sample counts per cell are small (15 to 120 requests), so p99 is close to the maximum.

**Errors.** No request failed by HTTP status. The server log shows 126 `public query timed out`: these pages answered 200 with an error state, which the first version of the test did not count. The test now detects it.

**Control run without writes** (40 s per stage): p50 815 to 1681 ms at 5 concurrent and 3153 to 11157 ms at 25; database CPU 1% and 25%; no timeouts. App CPU stayed at one core and total throughput at about 4 pages per second, so app rendering limits throughput and ranking writes drive database load. Idle single requests took 0.17 to 0.63 s.

**Ranking consistency** after both runs: queue empty, stored order identical to a direct recompute.

The admin badge query averaged 0.49 s under load (91 ms idle).

## 11. Database role for the ranking job

- A role with only `EXECUTE` on `public.process_package_rank()` runs the job, because the function is `SECURITY DEFINER`. The same role cannot read photographers, leads, the queue or `auth.users`, and cannot call the inline recompute. Verified in `test-database` with a role that is rolled back afterwards.
- pg_cron already runs the job as `postgres`, so the app does not strictly need the right. Without it, new order takes up to about a minute.
- A separate worker login would not reduce risk today: the same app process holds the general connection, which needs far more rights than the ranking job (N19). So no role, grant or connection string was added.
- `anon` and `authenticated` still cannot execute the job. RLS is unchanged.

## 12. Cloudflare R2 test (waiting for you)

1. In Cloudflare, create a separate test bucket with public access, and an API token limited to that bucket.
2. Run `scripts/test-r2-live.mjs` as described at the top of the file, with the `R2_TEST_*` values and `--yes`.

It refuses the app's own bucket or public URL, writes two tiny objects under the all-zero owner id, checks upload, public read, copy and delete, and removes them.

## 13. D6 and D7: verification evidence

**Database level** (`test-database`, rolled back): a second run inside 30 s is refused with the seconds to wait and keeps the queue; a failed recalculation raises, keeps the queue and does not use up the interval, and the retry succeeds at once; an admin ranking-rule change recomputes inside the write; queued result equals a direct recalculation; the database job waits out the rest of the interval, then runs.

**Benchmark** (`test-rank-queue`, throwaway database, 3,011 photographers and 18,078 packages, one write per 0.5 s for 120 s):

| | Before (0058) | After (0059) |
|---|--:|--:|
| Full recalculations | 81 | 5 |
| Time spent recalculating | 99% | 11% |
| Average database CPU | 96% | 14% |
| New order p50 / p95 / max | 2.7 / 4.2 / 5.1 s | 17.2 / 31.2 / 33.9 s |
| Smallest gap between run starts | none | 30 s |

**Failure run** (160 s, recalculation broken from 40 s to 80 s, concurrent writers): 213 writes, 104 failed attempts, all queued changes covered after repair, stored order equal to a direct recalculation, maximum delay 68.9 s.

**Application level** (`test-rank-app`, real production build, real browser, database job paused or active as stated):

1. Price change through the photographer panel: saved, package sent to review; the app ran the recalculation (queue empty, interval clock advanced); the cached profile page stopped showing the old price at once; stored order equal to a direct recalculation.
2. Review submitted inside the interval (database job paused): held back in the queue, then drained by the app itself within 40 s; the cached profile showed the review; order equal to a direct recalculation.
3. Failed recalculation with the database job active: while broken, changes stayed queued and the cached search page kept the old order; 6 concurrent writers plus one app review lost nothing (19 reviews kept); after repair the database job drained the queue; the database ranked the cheaper package first; the app's second cache expiry (about 65 s after the failed run) made the cached search page show the new order; the server log recorded the failed run.
4. Afterwards: database job schedule `30 seconds`, test function removed, queue empty, local data back to 11 photographers, 78 packages, 10 services.

**Test corrections:** the first versions of the app test assumed a 5-star review outranks a lower price (it does not), and a stray queued row. The test now moves the order with price. `test-ranking.sql` and the reviews browser test needed the interval; they now allow a run first, or wait up to 40 s.

**D7:** 8 keys: `profile/451bf630-…/photo/a588a429-…`, `profile/451bf630-…/banner/84bb97d6-…`, `packages/451bf630-…/6f475a9a-…/83d63ad6-…`, `banners/53262839-…`, `packages/77524000-…/6a8670f7-…/a534c3e0-…`, `packages/77524000-…/e56e88d8-…/4c8e7220-…`, `packages/77524000-…/bba4ff7e-…/e15e09f2-…`, `packages/bcb0763e-…/8242fe2d-…/0fac915c-…` (all `.webp`, 950 to 1,552 bytes, created 20:07 to 20:16 local on 2026-12-14). Each matched the bucket on key, size and time, none was referenced in the local database, each was deleted individually; afterwards R2 returned "absent" and the public URL 404 for all eight, and the bucket count fell from 190 to 182 with no other key removed. Full keys: `r2-inventory.txt` and `r2-delete.txt` in the session scratch folder. Production data could not be queried; these objects belong to local test accounts.

## 14. Migration 0059

**Why it exists.** 0058 made writes cheap by queueing a full recalculation instead of running it in the write, but it still ran one full recalculation (2 to 5 s of database work) for every batch of writes. Under constant writes that was almost continuous (load test: 99% of time, 96% database CPU) and made public pages time out. 0059 limits it to one run per 30 s; every write in between is covered by that run.

**What it does.** Adds `app_private.rank_state` (time the last run started) and `app_private.rank_due_in()`; replaces `public.process_package_rank()` (now returns 0 when nothing is queued, otherwise the seconds to wait, and uses a tried lock); adds `public.process_package_rank_cron()`, which waits out the interval; changes the existing job `process-package-rank` to run every 30 s. It drops and recreates one function and changes one schedule. It does not read, change or delete rows of your tables.

**Required for production?** Not for correctness: 0056 to 0058 work without it, and the application code also works with the 0058 function (it reads `true` as one second to wait, then `false` as done). It is **recommended**: without it, sustained writes keep the database busy recalculating. Deploying the new code needs only 0058. Do not skip it and then rely on the 30 s behaviour or on the numbers in section 13.

**Safety.** Applied only to the local database; not applied to production. Rollback: `supabase/rollback/0059_rollback.sql` (restores the 0058 function and the every-minute job; deploy the previous code first). The rollback was written but not rehearsed. Production prerequisites: pg_cron 1.5 or later for `'30 seconds'` (N22), and the function owner/grants as in 0058.
    