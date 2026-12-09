# PP.In Phase 5: Operations & Infrastructure Implementation Report

Date: 2026-12-08. Source: `PP_IN_PHASE_5_OPERATIONS_INFRASTRUCTURE_AUDIT.md`. Nothing was committed, pushed or deployed. Production was not accessed. No migration was applied outside a disposable local database, and no migration file was changed. Phase 6 was not started.

## 1. Executive summary

- Added: health endpoints, structured logging, start-up configuration checks, CSP report collection, a hardened and health-checked container, an extended CI workflow, a gated (but intentionally non-deploying) release workflow, Dependabot, and an operations runbook.
- A defect the audit did not list: **the Docker image could not be built from the repository.** The build needs `DATABASE_URL` and public values, and the Dockerfile passed none. It now builds.
- Another: the Docker build context included local scratch files from the repository root, some holding credentials. They are now excluded.
- **Production is not ready to launch.** Hosting, backups, restore, monitoring and production settings are open.
- **CI has never run on GitHub.** The workflows are uncommitted. Their steps were exercised locally.

Two audit statements did not hold:

- OPS-043 recommends enabling R2 versioning. R2 does not implement it ([S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/)).
- OPS-001 says no workflow exists. An uncommitted `.github/workflows/ci.yml`, newer than the audit, was already in the working tree. It was extended, not replaced.

## 2. Findings and status

Statuses: **Fixed** (verified locally), **Partial**, **Prior** (fixed in an earlier phase), **Production** (needs access or a decision), **Deferred**, **No change**.

| ID | Sev. | Status | Notes |
|---|---|---|---|
| OPS-001 (+023) | Critical | Partial | CI written; not yet run on GitHub |
| OPS-002 (+036) | Critical | Fixed | `/api/health`, `/api/health/live`. Auth and R2 are deliberately not probed |
| OPS-003 (+031, 032) | High | Partial | JSON logging and a central error hook. No error tracking service or alerting (needs approval) |
| OPS-004 | High | Production | Inventory in the runbook; start-up and build checks. Real secret storage unverified |
| OPS-005 (+024) | High | Partial / Production | Approval gate and runbook. No provider chosen; deploy step fails on purpose |
| OPS-006 | Medium | Production | Start-up warning when unset |
| OPS-007 | Medium | Fixed | Base image pinned by digest; Dependabot updates it |
| OPS-008 | Info | No change | |
| OPS-009 | Medium | Deferred | Depends on hosting. A compose file with its own database would not match Supabase |
| OPS-010 | Low | Fixed | Package managers removed from the runner (image 404 MB). `npm prune` is unnecessary with standalone output |
| OPS-011 | Low | Deferred | Limits depend on host and load test |
| OPS-012 | High | Fixed | `.env.example` completed. Twilio, S3, OpenAI and SendGrid belong to disabled or commented Supabase features and were not added |
| OPS-013 | High | Fixed | Build and start-up checks |
| OPS-014 | Medium | No change | The default already sends `noindex`; indexing needs an explicit build value |
| OPS-015 | Medium | No change | Placeholder in an example file; local port is bound to 127.0.0.1 (as Phase 3) |
| OPS-016 | Low | Partial | One documented table instead of several example files |
| OPS-017 | High | Fixed | `HEALTHCHECK` in the image |
| OPS-018, 019, 020 | Info | No change | Confirmed good |
| OPS-021 | Low | Fixed | |
| OPS-022, 027 | Low / High | Partial | Image build, smoke test and Trivy scan in CI. No registry push |
| OPS-025 | High | Fixed | Dependabot and `npm audit` (production dependencies) in CI |
| OPS-026 | High | Fixed | gitleaks over full history in CI. GitHub secret scanning setting unverified |
| OPS-028 | Medium | Production | GitHub settings; steps in the runbook |
| OPS-029 | Medium | Deferred | Runbook says to tag releases |
| OPS-030 | Low | Partial | Existing suites run in CI (`npm test`, security). The audit overlooked these scripts. No new framework |
| OPS-033, 034 | Medium | Production | Needs a service |
| OPS-035 | Low | Partial | Application logs are scrubbed. Next.js's own error output is not |
| OPS-037 | High | No change | Container stopped in about 1 s on SIGTERM (exit 143). Draining of in-flight requests not tested |
| OPS-038 | High | Production | Same as DB-034 |
| OPS-039 | Medium | Deferred | No measured failure; blanket retries risk duplicate writes |
| OPS-040 | Medium | Deferred | Set at the proxy once hosting is known. Only the health check has its own timeout |
| OPS-041 | Low | Deferred | |
| OPS-042 | High | **Open, launch blocker** | Procedure written; nothing verified |
| OPS-043 | High | Partial | R2 options and procedure documented; nothing configured |
| OPS-043-PROD | High | Production | |
| OPS-044, 045 | Medium | Fixed (documentation) | Runbook; never exercised |
| OPS-046 | Low | Production | |
| OPS-047 | High | Partial | Phase 3 policy plus report collection. Full policy still Report-Only |
| OPS-048 | High | Fixed (local config) | `secure_password_change = true` |
| OPS-048-PROD, 049, 050, 051 | High | Production | |
| OPS-052 | Medium | No change | Only client is this web app (SEC-010) |
| OPS-053 | Medium | Prior | Shared PostgreSQL limiter, unchanged |
| OPS-054 | Medium | Prior | Phase 3 origin and Fetch Metadata check, unchanged |
| OPS-055 | Medium | Prior | |
| OPS-056 | Low | Deferred | Code hygiene, outside operations |
| OPS-057 | Low | Deferred | |
| OPS-058, 059 | Low | Prior | Phase 2A |
| POT-OPS-001 to 011, 013 | | Production | Not verifiable locally |
| POT-OPS-012 | | Partial | Shutdown timing tested only |
| POT-OPS-014 | | Partial | Local image scan clean; the production image does not exist yet |

## 3. Files

**Created**

- `src/lib/log.ts`, `src/lib/env.ts`
- `src/instrumentation.ts`, `src/instrumentation-node.ts`
- `src/app/api/health/route.ts`, `src/app/api/health/live/route.ts`, `src/app/api/csp-report/route.ts`
- `.github/workflows/deploy.yml`, `.github/dependabot.yml`
- `docs/OPERATIONS.md`, this report

**Modified**

- `.github/workflows/ci.yml` (pre-existing, untracked)
- `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`, `README.md`
- `next.config.ts` (build-time secret check, `report-uri`)
- `supabase/config.toml`
- `scripts/test-security.mjs` (6 new checks, one secret-scan allow comment)
- Logging calls only: `src/lib/{auth-email,r2,rate-limit}.ts`, `src/app/auth/callback/route.ts`, `src/app/api/auth/{google,name}/route.ts`, `src/app/api/{admin,photographer}/uploads/route.ts`

Earlier phases' uncommitted work was left in place.

## 4. Implementation notes

- **Health.** Liveness has no dependencies, so a database outage does not restart containers. Readiness runs `select 1` with a 3 s limit; concurrent probes share one query. Responses carry only a status and are not cached.
- **Logging.** One JSON line per event, no dependency. Query parameters, emails, long numbers, tokens and URL passwords are removed. `onRequestError` records method, path without query string, route and digest; never headers or bodies. Scrubbing is pattern-based and cannot catch every personal value, such as a name inside a database message.
- **Configuration checks.** The server exits with status 1 in production when required values are missing. The build fails when a secret is exposed through `NEXT_PUBLIC_`. Missing R2 values and proxy hops only warn.
- **CSP reports.** Public endpoint, 8 KB cap, 30 reports per minute per instance; logs directive, blocked origin and page path.
- **Container.** Digest-pinned base, `DATABASE_URL` as a BuildKit secret (not found in image history), non-root user, no package managers.
- **CI.** Jobs `verify`, `secrets`, `image`; actions and scanner images pinned; weekly run. Supabase CLI pinned to 2.109.1.
- **Release gate.** Manual, `main` only, full CI, GitHub environment approval, then an explicit failure.
- **Compose.** The `app` service now needs `APP_DATABASE_URL`, pointing at a Supabase-schema database. It no longer uses the plain `db` service, which has no `auth` schema. This compose path was only validated with `config`, not run.

## 5. Tests

Run on a copy of the project without `.env.local`, against a disposable Supabase stack (`ppops`, ports 553xx), with fake R2 credentials and a stub. The stack was removed afterwards.

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | 0 errors, 25 warnings |
| `npm test` | 143 pass, 0 fail |
| `npm run build` | Pass |
| `test-security.mjs`, all sections | 76 pass, 0 fail |
| `test-photographer` / `test-reviews` / `test-admin` | 46 / 36 / 12 pass |
| Health: database up / down | 200 / 503 (liveness stayed 200) |
| Start without `DATABASE_URL` (host and container) | Exit 1, variable named, no value |
| Build with a `NEXT_PUBLIC_` secret name | Refused, no value printed |
| Docker build, container health | Pass, `healthy`, runs as `app` |
| Trivy, HIGH and CRITICAL with a fix | No findings |
| gitleaks, Git history | 1 finding: a throwaway test password in a local tool checkpoint commit. Allow comment added |
| gitleaks, files that would be committed | No findings |
| `actionlint` | Pass |
| `docker compose config` | Pass |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npm audit` (with development) | 6 (1 critical, 4 moderate, 1 low). Not upgraded |

**Existing failures, still open**

| Suite | Result | Compared with earlier phases |
|---|---|---|
| `test-cms` | 53 pass, 1 fail (`auth` reserved slug) | Same |
| `test-public` | 113 pass, 2 fail (portfolio videos), cleanup `ECONNREFUSED` | Same as Phase 4 |
| `test-seo` | 185 pass, 2 fail (city+service links; seed JSON-LD) | Both were among Phase 4's 3. Seed data differs |
| `test-auth` | 12 pass, 2 fail, stops at forgot-password | Same failures as Phase 3 |
| `test-forms` | 2 pass, 2 fail, then times out | Same as Phase 3 |
| `seed:dev` | Fails on `packages_offer_price_min` | Same |

**Not run**

- `test-cms-browser`, `test-reviews-browser`: need complete seed data.
- `test-uploads`: needs a real R2 bucket.
- The GitHub workflows themselves.
- Password change with a session older than 24 hours under `secure_password_change`.
- Load, concurrency and chaos tests.

## 6. Production configuration still to do

1. Rotate `SENDPULSE_SMTP_PASS` and update deployment secrets.
2. Choose hosting and complete `deploy.yml` (runbook section 4).
3. Create GitHub environments, secrets, reviewers and branch protection; enable secret scanning.
4. Set all variables per environment, including `TRUSTED_PROXY_HOPS`; keep the `Host` header intact.
5. Supabase: `secure_password_change`, other Auth settings, SMTP, OAuth redirect URIs, pooler limits.
6. R2: permissions, backup copy or bucket lock.
7. Log retention, alerts, uptime monitor, error tracking.
8. Apply `0040` to `0042` after a proven restore.

## 7. Carried forward from Phase 4

| Item | State |
|---|---|
| Migrations `0040`, `0041`, `0042` | **Not applied to production** |
| Production backup and restore | **Unverified** |
| `packages.price` | Kept; needs a separately planned migration |
| Deactivated photographers must not stay public | Operating rule: remove a photographer by setting `status = inactive`. Deleting only the login account leaves an approved profile public. No code change in this phase, and not re-tested here |
| `SENDPULSE_SMTP_PASS` | **Rotation not confirmed** |
| Failing and unrun suites | Section 5 |
| `0038` modified in the working tree | Confirm it matches production and commit it |

## 8. Backup and recovery readiness

**Not ready.**

| | State |
|---|---|
| Production database backups / PITR | Not verified |
| Production restore | Never tested |
| R2 image backup | None configured in the repository |
| Recovery targets | Not decided |
| Written procedure | Yes, untested against Supabase |

One local drill was run: `pg_dump -Fc` and `pg_restore` into a second database on the same server took 3 s with no errors, and the counts of photographers, auth users, policies, the `auth.users` trigger, grants and indexes matched. The data was tiny and the roles already existed. **This is not evidence that production can be recovered.**

## 9. Security readiness

Existing controls (RLS, shared rate limiter, CSRF checks, upload checks) are unchanged and their local tests pass. Added: secret, dependency and image scanning; safer logs; secret-exposure checks.

Open: CSP does not block inline script and is mostly Report-Only; one real violation appeared in local testing (`connect-src https://www.google.com` on `/photographer/dashboard`), so decide whether to allow it before enforcing. Production Auth, OAuth, R2 and email settings are unverified.

## 10. Deployment readiness

**Not ready.** The image builds and runs locally. There is no hosting target, registry, domain, TLS setup or executed pipeline. The build needs network access to the target database.

If the host is serverless (for example Vercel), the Dockerfile and `HEALTHCHECK` do not apply, and the start-up exit behaviour must be checked there.

## 11. Remaining risks and blockers

Blockers:

1. No verified backup or tested restore.
2. No hosting decision or deployment process.
3. No production monitoring or alerting.
4. SMTP password not confirmed rotated.
5. Production settings and secrets unverified; migrations pending.
6. Work since commit `b96bb5d` is uncommitted, so CI protects nothing yet.

Risks: connection pool size under load; per-IP limits if proxy hops are wrong; portfolio and SEO test failures of unknown cause; R2 deletions are unrecoverable without a second copy.

## 12. Launch readiness assessment

**NOT READY FOR PRODUCTION LAUNCH.** Phase 5 code is ready for your review. Local results do not establish anything about production.

## 13. Recommended next steps for Phase 6

Before it:

1. Review and commit, push to a branch, and confirm all three CI jobs pass on GitHub.
2. Rotate the SMTP password.
3. Decide hosting, recovery targets, monitoring service and R2 backup approach.

Then, as Phase 6 candidates:

1. Build staging and complete the deploy workflow.
2. Run a real restore drill, then apply `0040` to `0042`.
3. Investigate the `test-public`, `test-seo`, `test-auth` and `test-forms` failures and repair `seed:dev`.
4. Observe CSP reports on staging, then enforce.
5. Load test for pool size and limits.
