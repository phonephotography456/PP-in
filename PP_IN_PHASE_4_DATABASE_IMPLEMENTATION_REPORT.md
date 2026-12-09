# PP.In Phase 4: Database Implementation Report

Date: 2026-12-08. Source: `PP_IN_PHASE_4_DATABASE_AUDIT.md`. Nothing was committed or pushed. No existing migration was changed in this phase. Phase 5 was not started.

## 1. Executive summary

- 42 findings reviewed (DB-001 to DB-042), plus the DB-043 reference and POT-006.
- 4 fixed in Phase 4: DB-009, DB-013, DB-015, DB-023.
- 1 already fixed before Phase 4: DB-040.
- 2 new migrations: `0041` and `0042`. Neither has been applied to production.
- Most proposed indexes and query rewrites showed no benefit on seeded data, so they were not made.

**Action needed outside the database work:** during this phase a diagnostic command printed `SENDPULSE_SMTP_PASS` from `.env.local` into the session output (the filter matched `PASSWORD` but not `PASS`). The Phase 3 report records an earlier exposure of the same variable with rotation unconfirmed. Rotate this password. The value is not recorded in this report.

## 2. Environment

- `.env.local` points at port 54322, which is the unrelated Impetus stack. It was not used.
- All work ran on a disposable Supabase stack (`ppdb`, ports 553xx, Postgres 17), stopped and removed afterwards.
- Performance data was synthetic, in a separate `perf` database: 2,000 approved photographers, 18,000 packages, 42,000 reviews, 42,000 portfolio images.
- R2 was replaced by fake credentials and, for the security suite, `scripts/r2-stub.cjs`.
- No production system was contacted.
- The 41 existing migrations applied cleanly to an empty database before any change.
- `supabase/migrations/meta/_journal.json` lists only `0000`. Migrations are hand-written SQL applied by the Supabase CLI, so the new files follow that convention.

## 3. Finding-by-finding status

Severity and classification are the audit's, unless a correction is stated.

### Confirmed defects fixed

| ID | Sev. | Evidence | Fix and verification |
|---|---|---|---|
| DB-009 | Medium | 13 non-partial indexes were leading-column duplicates of other indexes (confirmed from the catalog). | `0041` drops them; Drizzle schema updated. Plans use the wider index. A test fails if a duplicate returns. |
| DB-013 | High (impact is small) | `getProfile` ran a `min()` subquery per service plus a duplicate `EXISTS`. | One grouped inner join. 70 to 31 buffer hits, 0.25 to 0.12 ms. |
| DB-023 | High | `cascade_photographer_deletion` ran `ALTER TABLE ... DISABLE TRIGGER`. It held `ShareRowExclusiveLock` on `package_images`, blocking all other image writes until commit. | `0042` uses the `app.cascade_delete` flag already used since `0010`. Lock is gone; only `RowExclusiveLock` remains. Deletion removes the same rows. |

The audit's ownership failure for DB-023 did not apply on a clean apply: the function is `SECURITY DEFINER` and owned by `postgres`. The lock was the demonstrated problem.

### Improvement implemented

| ID | Sev. | Evidence | Fix and verification |
|---|---|---|---|
| DB-015 | Medium | **More than an over-fetch.** `getServiceShowcase` took the 80 cheapest packages and picked from those. When a service has more than 80 cheaper packages, premium never appears on the homepage. | SQL now ranks the cheapest package per level and photographer and returns at most 4 per level. The picker is unchanged. |

### Already fixed before Phase 4

| ID | Evidence |
|---|---|
| DB-040 | The 1% random cleanup no longer exists. Phase 3 replaced it with a sweep at most every 5 minutes per instance. The sweep took 10 ms on 100,000 rows, so no index or `pg_cron` job was added. The shared limiter is unchanged. |

### Reviewed, no change

| ID | Audit class | Reason |
|---|---|---|
| DB-006 | Defect, High | The existing partial index serves the lookup (0.17 ms, 9 rows). A photographer has at most 3 packages per service. **Not demonstrated.** |
| DB-007 | Defect, High | Existing `(photographer_id, service_id)` index serves it (0.1 ms). **Not demonstrated.** |
| DB-008 | Defect, Medium | `getLandingList` has no filters at all. **Incorrect finding.** |
| DB-010 | Defect, Medium | Segment index and unique `(photographer_id, slug)` serve it (0.4 ms). Cost is mostly RLS checks. **Not demonstrated.** |
| DB-011, DB-012 | Improvement | Small admin-managed tables; no query needs these indexes. |
| DB-014 | Defect, High | `count(*) OVER ()` computes every matching row first: 74 ms with one lateral join, against about 9 ms for the two current queries. It also returns no total for a page past the end. **Rejected.** |
| DB-016, DB-017 | Improvement | Grouping in JavaScript over small, cached results. Not measured. |
| DB-019 | Defect, High | Per-row ownership checks are indexed lookups. Denormalizing ownership would be an RLS redesign with no measured need. Accepted cost. |
| DB-020 | Defect, Medium | **Not a defect.** The audit's own detail says so: `is_admin()` is a primary-key lookup, run once per statement since `0032`, and says "Not a defect in the codebase". The summary table and the section 19 log disagree; the detail is correct. |
| DB-021 | Defect, Medium | Indexed `EXISTS` checks are what RLS costs here. A denormalized status column adds a consistency risk. |
| DB-022 | Improvement | **The audit's premise is wrong.** `anon` has column-level grants, which do not extend to new columns. `submitted_at` and `approved_at` on `photographers` (added in `0038`) are not readable by `anon`. A test now checks the private columns. |
| DB-027 | Improvement | Documented PostgreSQL behaviour, as the audit states. |
| DB-030 | Defect, Medium | History churn only. Tied to DB-001. |
| DB-032 | Improvement | On a clean apply as `postgres`, `anon` has no write, `TRUNCATE`, `TRIGGER` or `REFERENCES` privilege on any public table. A test now checks this. |
| DB-036 | Improvement | No lost update was demonstrated. A blanket isolation change would add serialization failures with no handler. |
| DB-037 | Improvement | Admin-only paths; no contention evidence. |
| DB-039 | Defect, Medium | Size is already bounded by a check constraint. Monitoring belongs with production operations. |

### Needs a decision (deferred)

| ID | Decision needed |
|---|---|
| DB-001 | Approval to rewrite migration history. See section 9. |
| DB-002 | Approval for a destructive change: drop `packages.price` and `sync_package_prices`. No application query reads `price`, but the schema, the trigger and `test-pricing.mjs` still use it. The trigger also does other price work, so it must be reduced, not simply dropped. |
| DB-025 | Product rule: when a photographer is deleted, should reviews be deleted (current), anonymised, or retained? The application has no photographer-delete action today. Keeping reviews needs schema changes. |
| DB-038 | Retention period for `inactive` rows. No growth data exists. |

### Production verification (deferred)

| ID | Local result | Still to verify |
|---|---|---|
| DB-028 | `assign_default_role_trigger` exists after a clean apply (`0007`). The audit read only `0004`. | The trigger exists in the hosted project. |
| DB-031 | **Not a defect on a clean apply:** every public table and function is owned by `postgres`. The audit showed only that `0030` fixed two tables. A test now checks ownership. | Ownership in production. Memory of an older local database shows objects created by `supabase_admin`, so do not assume. |
| DB-034 | No local change. | Pooler limits against real instance count. |
| DB-041 | No local change. | Backup schedule, PITR and a test restore. |

### Documented

| ID | Result |
|---|---|
| DB-042 | Rollback SQL is in the header of `0041` and `0042`. For data loss or a failed migration, restore from backup/PITR, which depends on DB-041. |

### Informational (no action)

DB-003, DB-004, DB-005, DB-018, DB-024, DB-026, DB-029, DB-033, DB-035.

### Report inconsistencies

- **DB-043** appears only in the section 14 "Low" list. It has no finding. Section 19 shows migration rollback was renumbered from old DB-043 to DB-042. Nothing was implemented for it.
- **DB-005** is informational in its detail and the section 12 table. Its appearance in the "Low" list is an error. No backfill was done.
- The section 12 table contains 18 confirmed defects, not 20, and 9 informational items, not 10. Actionable findings total 33, not 35.

## 4. Files and migrations changed

| File | Change |
|---|---|
| `supabase/migrations/0041_drop_redundant_indexes.sql` | New (DB-009) |
| `supabase/migrations/0042_photographer_delete_without_alter_table.sql` | New (DB-023) |
| `src/db/schema/` (10 files) | Remove the 13 dropped indexes and one unused import |
| `src/lib/public.ts` | DB-013, DB-015 |
| `scripts/test-database.mjs` | New, 8 checks |
| `package.json` | `npm test` also runs `test-database.mjs` |

## 5. Schema changes and rationale

- **Indexes:** `cities(state_id)`, `package_images(package_id)`, `packages(photographer_id)`, `packages(status)`, `photographer_phones(photographer_id)`, `photographer_services(photographer_id)`, `photographers(status)`, `portfolio_images(segment_id)`, `portfolio_images(status)`, `portfolio_segments(photographer_id)`, `service_reviews(photographer_id)`, `service_reviews(status)`, `smartphone_models(brand_id)`. Each is covered by a wider index.
- **Function:** `cascade_photographer_deletion` only. Actor check, deleted rows, grants, `SECURITY DEFINER` and pinned `search_path` are unchanged.
- No table, column, constraint, policy or grant changed.

## 6. Migration safety

- Applied to the existing disposable database with `supabase migration up --local`, and to the seeded database in one transaction.
- Applied to an empty database with `supabase db reset` (all 43 in order).
- No data backfill and no data change.
- `DROP INDEX` takes a brief exclusive lock per table. `0041` sets `lock_timeout = 5s`, so it fails instead of queueing; re-run it if that happens. It is not `CONCURRENTLY`, which cannot run inside a transaction.
- The new application code works with or without these migrations, so deploy order does not matter.
- Per project notes, production history matched through `0039`. If so, a push would also apply `0040`. Read all pending files and run `db push --dry-run` first. Push only with your approval.
- `0038` shows as modified in the working tree. That change predates this phase; project notes say it is the version pushed to production on 2026-11-29. Not verified against production.

## 7. Tests and results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | 0 errors, 25 warnings |
| `npm run build` | Pass |
| `npm test` (RLS, pricing, database) | 143 pass, 0 fail (needs one admin user) |
| `test-database.mjs` before the new migrations | 2 expected failures (DB-009, DB-023), then 8 pass after |
| `test-security.mjs` with `SECURITY_DB=1`, `APP_URL`, `SERVER_LOG` | 70 pass, 0 fail |
| `test-photographer` / `test-reviews` | 46 / 36 pass |
| `test-admin` | 11 pass; review moderation skipped (no reviews) |
| `test-cms` | 53 pass, 1 fail (`auth` reserved slug, also reported in Phase 3) |
| `test-public` | 113 pass, 2 fail, and a connection error (`ECONNREFUSED`) ends part of the run |
| `test-seo` | 198 pass, 3 fail |

`test-public` and `test-seo` were repeated with the original `src/lib/public.ts`: same counts, same failing check names. The failures predate this change and were not investigated. The comparison used the new migrations in both runs.

**Showcase check:** the new candidate query picked the same packages as an unlimited read in 203 of 203 cases (3 large services and 200 random small pools with tied prices). The old 80-row limit differed in 2. This check reproduced the query in SQL; the Drizzle version is covered by the type check, build and public suite.

**Not run:**

- `test-auth`, `test-forms`: Phase 3 records existing failures, and the changes do not touch those flows.
- `test-cms-browser`, `test-reviews-browser`: need seed data; Phase 3 records that `seed:dev` fails.
- `test-uploads`: needs a real R2 bucket.
- No dedicated concurrency test. The DB-023 lock change was checked through `pg_locks`; image-limit triggers are unchanged.

The local `.next` folder was last built against the disposable stack. Rebuild before running the app.

## 8. Performance measurements

Synthetic data, same machine, rolled-back transactions.

| Measure | Before | After |
|---|---|---|
| Public-schema indexes | 88 | 75 |
| WAL for 30,000 review inserts | 28.7 MB | 24.4 MB (15% less) |
| WAL for 30,000 portfolio image inserts | 16.9 MB | 12.4 MB (26% less) |
| DB-013 buffer hits | 70 | 31 |

Insert wall-clock time varied too much between runs to show a difference. No speed improvement is claimed for writes. The WAL figures exclude the first run, which included full-page writes.

## 9. DB-001: approval required

Migration history was not rewritten, squashed, renamed or reordered. The existing sequence applies cleanly, so there is no defect to repair urgently. If you want a baseline later: dump the schema from a database verified to match production, keep the old files in an archive, include grants, ownership, default privileges, the `auth.users` trigger and data inserted by migrations, compare the two resulting catalogs, and only then repair remote history.

## 10. POT-006: decision required

The request describes POT-006 as a phone-number length limit. The Phase 1 audit defines it differently: **the limit of 2 smartphone models per photographer** (`photographer_phones`), enforced only in the application, so two simultaneous saves could exceed it. No constraint was added for either reading.

- **Smartphone count:** confirm that 2 is a permanent rule. A trigger with an advisory lock, like the image limits, would enforce it. Existing rows must be checked first, because deactivated models are kept and count towards the limit.
- **Contact phone numbers:** the application accepts 10 digits starting 6-9 (`phone10`). Confirm whether only Indian mobile numbers are supported, then check existing data before adding a constraint.

## 11. Remaining risks and dependencies

- Backups and restore are unverified (DB-041). This is the largest open risk.
- Production schema drift, ownership, grants and the auth trigger are unverified (POT-DB-001, DB-028, DB-031).
- Index and query behaviour was measured on synthetic data, not production traffic.
- The 2-smartphone limit can be exceeded by concurrent saves (POT-006).
- Deleting a photographer directly in the database permanently deletes their customer reviews (DB-025).
- Pre-existing test failures in `test-cms`, `test-public` and `test-seo` remain.
