# Phase 0 report: preserve, verify, release preparation

Date: 2026-12-23. Local work only. No production access beyond one read-only call that lists which Supabase account the CLI uses. No push, merge, deployment, production migration, production setting change, category activation, or change to the old Makeup branch, its worktree or its backup.

**Result: Phase 0 is not complete. Its local parts are done; production verification is blocked on your access (B2), and the release itself needs your separate approvals.**

---

## 1. Acceptance status (from the plan of record)

| Phase 0 criterion | Status |
|---|---|
| `projects list` shows PP.IN | **Not met.** The CLI is logged into another account and sees only "overseasnursing's Project". `~/.pp-in/supabase-token` does not exist |
| A backup is restored into a separate environment | **Not met.** Needs B3 (staging) and B4. Existing local files: an encrypted restore-tested dump of 2026-12-15 and a data-only export of 2026-12-22 (not restore-tested, no schema) |
| Production matches the repository | **Not verified** (needs B2). Offline evidence in section 3 |
| Pending migrations applied with identical row fingerprints | **Not done, not authorised** |
| Health check green after release | **Not done** (no release) |
| Preserve the old Makeup work | **Done and verified** (backup and bundle match the worktree byte for byte) |

---

## 2. Local verification (done)

| Check | Result |
|---|---|
| `main` | `f8aed39`, working tree clean before the O4 changes |
| Local development database | In sync: 67 migration files, 67 applied versions, 30 tables, no drift found, untouched by any test |
| Isolated baseline (`c:/tmp/pp-baseline`, separate stack) | Retained as agreed; Postgres 17.12.0.002; built and tested (section 5) |
| Type check and lint | `tsc` clean; `eslint` 0 errors, 27 unused-import warnings |
| Production build | Success in 95 s, no warnings, 242 static pages |

---

## 3. What a release of `main` would apply

Pending migration files on `main` that I expect production to lack: **0070, 0071, 0072**. I earlier recorded production at 0061, but offline evidence says it is further ahead.

**Offline evidence (not a production check):** the file `C:\Users\shubi\PP-In-Backups\prod-2026-12-22\data.sql` (a data-only export dated 2026-12-22 14:44, 7 login rows). Its INSERT column lists show:

- `packages` has `reels_count`, `edited_photos_count`, `delivery_days`, so **0063 was applied**;
- `photographer_impressions` has rows, so **0062 was applied**;
- `photographers` has `is_draft` (0060) and **no `area_id`**, so **0071 was not applied**;
- tables from 0070 and 0072 are absent from the export, but a data-only export omits empty tables, so that is inconclusive.

So production was probably at 0063 on 2026-12-22 and the release delta is 0070 to 0072. This is an inference and must be confirmed read-only once PP.IN access works. The link cache `supabase/.temp/postgres-version` reads **17.12.0.002**, which `supabase link` writes from the remote database, so production Postgres is probably 17.12.0.002 (used for the CI pin).

### Review of the pending migrations

| Migration | Content | Risk |
|---|---|---|
| 0070 | New table `photographer_slug_redirects`, trigger on slug change | Additive; no existing rows touched. Rollback script exists |
| 0071 | New table `areas`, nullable `photographers.area_id` with an index, a check trigger, one new `anon` column grant | Additive. **The table arrives empty.** Locally 24,837 areas come from `scripts/seed-areas.mjs`; seeding production is a data write needing your separate approval. Until seeded, photographers simply have no area. Rollback script exists |
| 0072 | New table `city_slug_redirects`, trigger that moves page text keys on a city rename | Additive. Rollback script exists |
| 0062 and 0063 (if production lacks them) | Impressions table; three nullable `packages` columns with range checks | Additive and safe on existing rows. **No rollback script exists for 0063**; one should be written before any release that includes it (drop three constraints and three columns, which discards entered values) |

Deployment order: migrations first, then code. The new code reads `photographer_slug_redirects` and `city_slug_redirects` in the proxy and `areas` in listings; deploying code first would degrade 404 and redirect handling.

---

## 4. Production verification plan (read-only, runs once B2 is fixed)

Run only after `supabase projects list` shows PP.IN (use `scripts/supabase-pp.mjs`, which refuses any other project):

1. `migration list --linked`: confirms applied versions and my inference.
2. `db push --linked --dry-run`: lists exactly what would apply.
3. Read-only SQL (via `db query --linked -f`): row-count and fingerprint queries for the photographer tables; the application database role and its privileges; Postgres version; pg_cron version and jobs (including whether `'30 seconds'` schedules work); `select` of recent `cron.job_run_details` failures; confirm the trigger `assign_default_role_trigger`.
4. Backups: platform backup and point-in-time recovery status.
5. Compare production policies and grants to the repository's.

Output: a written verification report. Nothing is changed.

## 5. Release checklist (for later approval, not executed)

1. B2 to B4 resolved; hosting and staging decided.
2. Fresh backup, restore-tested into staging.
3. Rehearse 0070 to 0072 (and 0062 or 0063 if absent) on the restored copy; compare fingerprints.
4. Your approval to apply to production; apply migrations in order; compare fingerprints again.
5. Your approval to deploy code; deploy; health check; sign-in smoke test for each role.
6. Decide the areas seeding step separately.
7. Rollback scripts ready for each migration (add 0063's if relevant).

---

## 6. Baseline fixes you approved (O4): exact changes

These are **uncommitted working-tree edits in the original repository**. I did not stage or commit them. Nothing else in the repository changed.

| File | Change |
|---|---|
| `scripts/test-seo.mjs` | Line 142: expected text `16 approved smartphone photographers` becomes `16 smartphone photographers`. Line 189: regex `approved smartphone photographers? in ZZS State` becomes `\d+ smartphone photographers? in ZZS State`. Lines 327 to 336: the breadcrumb check now ignores the `FAQPage` and `ItemList` blocks that state and city pages emit alongside the graph block, and still requires exactly one graph block of two nodes |
| `scripts/test-portals-browser.mjs` | Lines 195 to 199: the admin screen no longer has an "Add city" form (cities are master data that admins enable), so the test inserts its fixture city by SQL and still tests deleting it through the admin screen. The "admin adds a city" check was removed because that feature no longer exists |
| `.github/workflows/ci.yml` | Before `supabase start` in the `verify` and `image` jobs, a step writes `supabase/.temp/postgres-version` = `17.12.0.002`, so CI no longer uses the CLI default 17.6 that crashes `test-database` |
| `docs/TESTING.md` (new) | How to run the suites safely: which suites have which side effects, how to build the disposable stack, storage-stub rules, login-limit clearing |
| `scripts/test-prep.mjs` (new) | Guarded helper: refuses non-loopback databases and requires `--confirm-disposable`; `--clear-rate-limits` and `--ensure-admin` |

### Results (in the isolated stack, with the edited files copied there)

| Suite | Before | After |
|---|---|---|
| `test-seo` | 233 pass, 4 fail | **237 pass, 0 fail** |
| `test-portals-browser` | 45 pass, 1 error | **48 pass, 0 fail** |
| `test-prep.mjs` guards | n/a | Refuses without the flag and for a non-loopback host; works against the isolated database |
| Edited test files | n/a | Pass `node --check` |

**Not verified:** the CI workflow itself cannot run here. I confirmed the pinning technique on the isolated stack (without the file the CLI chose 17.6.1.143; with it, 17.12.0.002) and checked the added lines by reading the diff, but no YAML parser was available to validate the file. GitHub's validation will run on your next push.

---

## 7. What I need from you

| ID | Need | Why |
|---|---|---|
| B2 | Log the Supabase CLI into the PP.IN account (or save a PP.IN access token as the only content of `C:\Users\shubi\.pp-in\supabase-token`) | The read-only verification in section 4 |
| B3 | Hosting provider and a staging environment | Restore rehearsal and release |
| B4 | Whether Supabase backups or point-in-time recovery are enabled, and where the 2026-12-15 backup key is kept | Restore proof |
| Approval | Writing a rollback script for 0063, if that migration turns out to be pending | Release readiness |
| Approval | Seeding `areas` in production later, as its own step | Data write |
| Decision | Whether you will commit the O4 changes (I have not) | Git is yours |

Phase 1 is not started and will not start without your approval.
