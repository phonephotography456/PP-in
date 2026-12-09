# PP.In Phase 6: E2E Integration and Launch Readiness Report (final verification)

Date: 2026-12-08. Nothing was committed, pushed or deployed. No production data, R2 object or migration was changed. One read of production migration history was attempted and was refused (HTTP 403). This version replaces the first Phase 6 report.

## 0. Final production-readiness pass (2026-12-09)

Nothing was committed, pushed, deployed or migrated. No production data or R2 object was touched. Production was read only through public HTTP requests and the Sentry API. No secret was printed. Sections 1-11 below are the earlier Phase 6 text. Where they conflict with this section, this section wins.

**Recommendation: NO-GO.**

### 0.1 Corrections to earlier sections

- **Production is already live.** `https://phonephotography.in` (Cloudflare in front of Vercel) and `https://pp-in.vercel.app` both answer 200. The GitHub repository `phonephotography456/PP-in` is public and has a Vercel deployment on commit `b96bb5d`, plus an open Vercel pull request (#1, Web Analytics). Section 9 ("no hosting") and `docs/OPERATIONS.md` section 4 ("To decide: hosting provider") are wrong. Who owns the Vercel project was not established: the Vercel CLI here is signed in to a different team (`Impetus`).
- **The live site runs old code.** `/api/health`, `/api/health/live` and `/llms.txt` return 404 there. None of the Phase 2-6 work is deployed. The live site sends `X-Robots-Tag: noindex, nofollow` (`ALLOW_INDEXING` is not `true` in that build), so it is hidden from search.
- **Vercel deploys on push.** `docs/OPERATIONS.md` step 5 says to turn this off, because it bypasses the CI and approval gate in `deploy.yml`. Not checked or changed. `main` is not branch-protected (GitHub API: `protected: false`).
- **CI has never run.** The remote has 0 workflows and 0 runs, because `.github/` is untracked. I cannot run it: the GitHub accounts on this machine have read-only access to the repository, and pushing is out of scope.

### 0.2 Evidence gathered

| Task | Result | Evidence |
|---|---|---|
| 1. Migration history, `0038` | **Not verified** | `supabase migration list --linked` returns 403. The CLI account does not own project `fcevkkmtxcdrjrefeuqn`. `.env.local` points to local Supabase only, so there is no other read path. The `0038` diff is 4 lines (trigger paused around the backfill); it applies cleanly in a fresh database. Project notes say `0038` was pushed on 2026-11-29. Unproven. |
| 2. Backup and restore | **Not verified** | Same access limit. No backup plan, PITR state or restore test was seen. R2 backup strategy is documented in `docs/OPERATIONS.md` section 6 but a choice is still open. |
| 3. SMTP rotation, production variables | **Not verified** | Production secrets are in Vercel and Supabase dashboards, which I cannot read. `.env.local` has an unrotated `SENDPULSE_SMTP_PASS` value of unknown age. **The local `.env.local` uses the same R2 public host as the live site (`pub-097a…r2.dev`), so local tests with real R2 keys could touch live images. I used a stub for all R2 calls.** |
| 4. Docker | **Verified locally** | Image built from the working tree: `health=healthy`, runs as `app`, `/api/health` 200, `/` 200, exits 1 without configuration, no database URL in image history. Trivy (HIGH/CRITICAL, fixed only): 0 findings. |
| 5. CI | **Reproduced locally, not run on GitHub** | See 0.3. |
| 6. Sentry | **Partly verified** | See 0.4. |
| 7. Tests | **All pass, including `test-forms`** | See 0.3. |

### 0.3 CI jobs reproduced locally

Run in a copy of the working tree (no `.env*`, no tool folders), against a disposable local Supabase with every migration through `0042` applied, and R2 stubbed. Docker Desktop on Windows, not Ubuntu runners.

| CI step | Result |
|---|---|
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npm run lint` | 0 errors, 23 warnings |
| `npm test` | 143 passed, 0 failed |
| `npm run build`, `npx tsc --noEmit` | passed |
| `/api/health` on the built app | `{"status":"ok"}` |
| `scripts/test-security.mjs` | 77 passed, 0 failed |
| Image build, health, no-config exit, Trivy | passed (0.2, row 4) |
| `test-forms.mjs` | **61 passed, 0 failed** |
| Gitleaks, files that would be committed | no leaks |
| Gitleaks, pushed history (`origin` refs and `HEAD`) | no leaks |
| Gitleaks, all local refs | 1 finding in `refs/cline/checkpoints/…` (a test-fixture password in `scripts/test-security.mjs`). Local ref only, never pushed. It would not fail CI. Delete that ref or ignore it. |

Notes: the first `test-forms` run failed 2 checks (no seed data) and a later one failed 1 check because my test environment had no mail container. Both were my setup, not the app. The run after fixing both passed 61 of 61. The earlier "browser crashes" did not recur.

### 0.4 Sentry

Verified with the Sentry CLI (account `phonephotography456`, organization `phone-photography`, project `pp-in`):

- A test error from the local dev server arrived on 2026-12-08 (issue `PP-IN-1`, environment `development`).
- The alert rule "Send a notification for high priority issues" is enabled and **fired** at 14:04 UTC that day. It emails issue owners. Email delivery was not confirmed.
- **No event from production exists.** The live site runs old code, so production error reporting is unproven.
- **No uptime monitor exists** (the Sentry uptime and cron monitor lists are empty). Nothing watches `/api/health`.
- Source maps are not uploaded.

### 0.5 Remaining manual actions (owner)

1. Sign in to the Supabase CLI as the account that owns `fcevkkmtxcdrjrefeuqn`, then run both commands in section 7. Compare the `0038` statements with the working-tree file.
2. In Supabase: confirm plan, daily backups and PITR. Restore into a separate project and record the result.
3. Rotate the SendPulse SMTP password, update Supabase Auth, and replace the value in `.env.local`. Use a separate R2 bucket or credentials for local work.
4. Decide R2 backup: second-bucket copy or bucket lock.
5. Vercel: confirm who owns the project; turn off deploy-on-push for `main` or protect the branch; decide whether to keep the Vercel Web Analytics pull request; set `DATABASE_URL` (pooler, 6543), `NEXT_PUBLIC_*`, `R2_*`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `GTM_ID`, `ALLOW_INDEXING=true` (only when ready to be indexed), `TRUSTED_PROXY_HOPS`. Vercel's function region was `iad1`; check it against the database region.
6. Rate limiting behind Cloudflare and Vercel: the per-IP limit uses `X-Forwarded-For` counted from the right. With two proxies in the chain the right value may differ, and an unset value makes all visitors share one bucket. Test on staging before launch.
7. Apply `0040`-`0042` to production **before** deploying this code (`0040` must come first). Needs your approval and the pre-checks in `PP_IN_PHASE_4_FINAL_CLOSEOUT.md` section 5.
8. Review and commit the working tree on a branch. Open a pull request so CI runs on GitHub, then fix any failure. Protect `main` with the CI jobs.
9. Add an uptime monitor on `/api/health` and confirm the Sentry alert email arrives. Trigger one production error after deploy.
10. Run `test-reviews-browser`, `test-cms-browser`, `test-portals-browser` and the unrun homepage-management screen once more after the final commit. Not re-run in this pass.

### 0.6 Decision

**NO-GO.** Local code quality is good: every suite that was run passes, including `test-forms`. The launch risks are in the unverified parts: production migration state, backups and restore, secrets, deploy gating and monitoring. The live site also runs code that is several phases behind. Move to **GO WITH CONDITIONS** after items 1, 2, 3, 5, 7, 8 and 9.

## 1. Verdict (earlier Phase 6 text)

**NOT READY.**

The code-level problems from the first report are fixed and every suite that was run passed. Production launch is still blocked by unverified migration history, no tested restore, no image backup, unconfirmed secret rotation, no hosting decision and CI that has not run. `test-forms` was skipped by owner decision.

**Test environment:** a copy of the working tree, a disposable local Supabase (since removed), a fake R2, a local stand-in for Sentry, and Chrome on a memory-limited Windows laptop. Local results prove nothing about production.

## 2. Remediation made

### Sentry

- **Cause of the size increase:** the browser SDK was part of every page's first load, with session replay, the feedback widget and browser tracing.
- Replay, feedback and browser tracing are removed. The SDK now loads when the browser is idle, or immediately if an error happens first. Without a DSN it never loads.
- New shared settings (`src/lib/sentry.ts`) for browser, server and edge: no user, cookies, headers, request bodies or query strings; emails, phone numbers and tokens are scrubbed. This is separate from log scrubbing.
- DOM and console breadcrumbs are off in the browser.
- The Sentry host is added to the CSP from the DSN. SDK telemetry is off.
- Server error monitoring is kept, with 10% server tracing.

**Trade-offs:** no session replays, no in-page feedback button, no browser performance data. Source maps are not uploaded (no `SENTRY_AUTH_TOKEN` configured), so browser stack traces will be minified.

**Privacy check:** an admin session typed text, logged to the console and threw an error; server errors were forced with sensitive values in the query, cookie and body. None of those test values, the admin email or password appeared in the traffic received by the stand-in. No replay data was sent. The CSP did not block Sentry. Scrubbing is pattern-based, so a personal name inside an error message could still be sent.

### JavaScript transferred per page (390 px viewport)

| Build | Public pages | Photographer / admin dashboard |
|---|---|---|
| Before Sentry was added | 145-149 KB | 159 / 150 KB |
| Sentry as first added | 271-275 KB | not measured |
| Now, with a DSN (about 60 KB arrives after idle) | 209-213 KB | 223 / 214 KB |
| Now, without a DSN | 149-153 KB | not measured |

### Database outage

- Public database reads give up after 8 s, new connections after 5 s, the rate limiter and account lookup after 3 and 5 s, Supabase Auth calls after 8 s.
- Login, register, verify, resend, forgot and reset answer **503** with a plain message. A failed Auth service is no longer reported as a wrong password.
- A friendly error page with "Try again" replaces the blank error. No internal detail is shown.

Result with the database paused:

| Request | Result |
|---|---|
| `/api/health` / `/api/health/live` | 503 in 3 s / 200 |
| `/` | 200 from cache |
| `/search`, profile | HTTP **200**, then the error page (5 s / 10 s) |
| Login / register / forgot | 503 with message (11 s / 5 s / under 1 s) |
| After the database returned | health, home, search and profile all 200 |

**Limitation:** streamed pages have already sent status 200 when the database call fails, so uptime monitoring must use `/api/health`, not a page. Signed-in panel pages and all writes have no new time limit; cutting off a write could report failure for a change that later succeeds. Signed-in behaviour during an outage was not tested.

### Google Tag Manager

Tag Manager now loads only when `GTM_ID` is set at build time.

> **Action required:** set `GTM_ID` to your container ID in the **production build**, or analytics will stop. Leave it unset everywhere else.

Checked: no Tag Manager reference in a build without `GTM_ID`; present in the Docker image built with a test ID. No consent banner exists; whether one is required is your decision.

### From the first pass

Reserved slug `auth`; demo seed prices; outdated or broken tests updated.

## 3. Test results

| Command (from the test copy) | Status | Passed / failed |
|---|---|---|
| `npx tsc --noEmit` | Passed | |
| `npx eslint` | Passed | 0 errors, 25 warnings |
| `npm run build` | Passed | |
| `npm audit --omit=dev` | Passed | 0 vulnerabilities |
| `npm run seed:dev` | Passed | |
| `npm test` | Passed | 143 / 0 |
| `node --env-file=.env.local scripts/test-rls.mjs` | Passed | 112 / 0 |
| `... scripts/test-pricing.mjs` | Passed | 23 / 0 |
| `... scripts/test-database.mjs` | Passed | 8 / 0 |
| `... scripts/test-cms.mjs` | Passed | 54 / 0 |
| `... scripts/test-admin.mjs` | Passed | 14 / 0 |
| `... scripts/test-reviews.mjs` | Passed | 36 / 0 |
| `... scripts/test-photographer.mjs` | Passed | 46 / 0 |
| `SECURITY_DB=1 APP_URL=... SERVER_LOG=... R2_STUB_LOG=... node --env-file=.env.local scripts/test-security.mjs` | Passed | 77 / 0 |
| `... scripts/test-auth.mjs` | Passed | 47 / 0 |
| `... scripts/test-uploads.mjs` | Passed | 81 / 0 |
| `... scripts/test-public.mjs` | Passed | 115 / 0 |
| `... scripts/test-seo.mjs` | Passed | 201 / 0 |
| `... scripts/test-reviews-browser.mjs` | Passed | 34 / 0 |
| `... scripts/test-cms-browser.mjs` | Passed | 57 / 0 |
| `... scripts/test-portals-browser.mjs` (new) | Passed | 49 / 0 |
| `... scripts/test-forms.mjs` | **Intentionally Skipped — Owner Decision** | Not counted |

The three `npm test` suites are also listed individually. After these runs, one line in `next.config.ts` changed (`GTM_ID` inlined); build, type check and the Docker build were repeated, the other suites were not.

### `test-forms`

**Form browser-test coverage is unverified.** The script and its assertions are unchanged by this decision and it should be run before launch, for example in CI. For the record only: one run that had already started finished with 61 of 61 checks before the instruction arrived, and a second was stopped part way. Neither is counted as a pass. The earlier browser crashes were not reproduced in that one run, so their cause (Sentry replay or low memory) is not established.

## 4. Browser verification

**Passed (`test-portals-browser`, 49 checks):**

- Onboarding: redirect to the wizard, no skipping, all five steps with image uploads, submission for review, wizard closed afterwards.
- Dashboard figures and queue counts match the database.
- Photographers: approve (publishes the submitted package), edit, cancel a rejection, deactivate (profile returns 404), reactivate.
- Packages: unpublish, publish, reject.
- Portfolio images: approve, hide, approve again.
- Master data: add, edit, deactivate and delete for brands, models and services, with delete confirmations cancelled and accepted.
- Locations: add a state with an image upload, add and delete a city, delete the state.
- A photographer cannot open admin screens.

Review moderation, blog and landing pages are covered by the other two browser suites.

**Not run:** homepage management screen (banners, featured photographers, branding, section order, its delete confirmation); accepting a photographer rejection.

**Does not exist:** there is no customer/reviewer management screen. Admins only moderate reviews.

**Blocked:** Google sign-in. No test OAuth credentials are configured.

## 5. Docker verification

Image built from the current working tree against the disposable database.

| Check | Result |
|---|---|
| `docker build` with the `database_url` secret and public build arguments | Passed (461 MB) |
| Container health status | `healthy` |
| `/api/health` / `/api/health/live` | 200 `{"status":"ok"}` / 200 `{"status":"ok"}` |
| `/` | 200 |
| Runs as | `app` (not root) |
| Database password in image history; `.env` files in image | None; none |
| Start without `DATABASE_URL` | Exits 1 |

One start-up configuration warning was logged, as expected without R2 values. The image was not vulnerability-scanned in this pass.

## 6. Security

RLS, authentication, authorization, CSRF, upload validation and rate-limit checks passed. The full CSP is still Report-Only. Not re-run since the first pass: rate limiting across two instances and R2 outage behaviour (both passed then; the limiter now also has a time limit).

## 7. Migration 0038: deployment blocker

- **Why modified:** the working-tree version pauses the `updated_at` trigger around a backfill, so existing rows keep their real timestamps.
- **Applied to production?** Project notes say this version was pushed on 2026-11-29. **This could not be verified:** `supabase db query --linked` returned HTTP 403 for the signed-in account.
- **Safe to deploy?** It applies cleanly to an empty database. If production already records `0038`, it will not run again. If production does not, it would run, and that case has not been rehearsed on a copy of production.

**Blocker until verified.** Sign in with the account that owns the project, then run:

```bash
npx supabase migration list --linked
npx supabase db query --linked "select statements from supabase_migrations.schema_migrations where version = '0038'"
```

Compare the result with the working-tree file, then commit that file. Do not edit migration history. `0040`-`0042` remain unapplied to production.

## 8. Decisions for the owner

Nothing below was changed.

| Decision | Current behaviour |
|---|---|
| May offer price equal base price? | The database allows it; the form rejects it, so such a package cannot be saved unchanged |
| May register and password recovery reveal that an account exists? | They do, with rate limits |
| Migrate old per-package YouTube links? | They are no longer shown. Check: `select count(*) from packages where youtube_url is not null` |
| Restore city+service links on service pages? | Removed; pages remain in the sitemap and are linked from profiles |
| Must `/search` layout shift be fixed before launch? | CLS 0.103, just above the 0.1 threshold |

## 9. Production blockers

| Blocker | Action |
|---|---|
| Migration `0038` unverified | Section 7 |
| No tested database restore; backups unverified | Check the plan, restore into a separate project |
| No R2 image backup | Second-bucket copy or bucket lock |
| SendPulse password rotation unconfirmed | Rotate and update Supabase Auth |
| No hosting, region, domain or deploy step | Choose, complete `deploy.yml`, rehearse rollback on staging |
| CI not run; work since `b96bb5d` uncommitted | Review, commit to a branch, confirm all jobs |
| Production settings unverified | Variables in `docs/OPERATIONS.md`, including `GTM_ID`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `TRUSTED_PROXY_HOPS` |
| Monitoring and alerting unverified | Sentry alerts; uptime check on `/api/health` |
| `test-forms` skipped | Run in CI or on a larger machine |

## 10. Remaining risks

- Homepage management and Google sign-in are unverified.
- No load test on production-like infrastructure; connection pool size is untested.
- Some `localhost` page views from the first pass may appear in Google Analytics for 2026-12-08.
- `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` are build-only values read by pages that revalidate at run time, so the tags may disappear after revalidation. This was reasoned from the code, not tested.

## 11. Conditions for a better verdict

**READY WITH CONDITIONS:** migration history verified, restore proven, image backup in place, SMTP password rotated, CI green, and a staging deployment that passes smoke tests.

**READY:** additionally `test-forms` passing, migrations applied, monitoring alerts working and a successful production smoke test.
