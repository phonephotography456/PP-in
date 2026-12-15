# PP.In: production readiness review for migrations 0056 and 0057

Date: 2026-12-14. Nothing was pushed or applied to production, and nothing was deployed, committed or pushed to Git.

> **Addendum, 2026-12-14.** A third migration, `0058_rank_queue_review_pages.sql`, was added after this review. The pending set is now **0056, 0057 and 0058**, the code must be deployed right after the migrations, and the pre-check is `supabase/rollback/0056_0058_prod_precheck.sql`. See `PP_IN_DATABASE_FINAL_SIGNOFF.md` section 8. The recommendation below is unchanged.

## Recommendation: NO-GO for now

The SQL passed every check that could be run locally. **Production itself could not be checked at all**: the Supabase CLI is logged into an account that cannot access project `fcevkkmtxcdrjrefeuqn`.

### Blockers

| # | Blocker | How to clear it |
|---|---|---|
| B1 | CLI is on the wrong account. It lists only one unrelated project; `migration list --linked` and `backups list` return 403 | Run `npx supabase login` with the PP.In account |
| B2 | Production migration history, policies, object owners and table sizes are unverified | Run the pre-check (section 8) and `db push --linked --dry-run` |
| B3 | Backup and point-in-time recovery status is unknown | `npx supabase backups list --project-ref fcevkkmtxcdrjrefeuqn`, or Dashboard > Database > Backups |

The local project link does point at the right project (`fcevkkmtxcdrjrefeuqn`). Only the login is wrong.

## 1. Pending migrations

Locally, exactly two files are newer than 0055:

- `supabase/migrations/0056_rls_policy_performance.sql`: 38 `ALTER POLICY` statements. No table or data change.
- `supabase/migrations/0057_list_indexes_rank_triggers.sql`: creates 4 indexes, drops 1, recreates the `rank_on_reviews` trigger, sets `work_mem` on `refresh_package_rank()`.

That these are the only two pending **in production** is **not verified**. The last recorded state is production at 0055 (2026-12-12).

## 2. How this was tested

A throwaway local database was built by replaying migrations 0000–0055 as the `postgres` role (the `pg_cron` scheduling block was skipped; that extension only installs in the main database). On it:

| Check | Result |
|---|---|
| CLI dry run | Lists exactly 0056 and 0057 |
| CLI push | Both applied |
| Catalog after push vs the local development database | No differences |
| Rollback run as `postgres`, then catalog vs 0055 | No differences (policies, indexes, triggers, functions, grants) |
| Forced error at the end of 0057 | 0057 fully undone; 0056 stayed applied |

This is a rehearsal on PostgreSQL 17.12, not on production. The production version is unknown.

## 3. Security findings

**Old against new access comparison.** For anonymous, admin, five photographers (approved ×2, pending, rejected, inactive), two customers and a photographer with no profile, every row of every `public` table was read, updated and deleted one at a time, plus a set of inserts, ownership takeovers and package reassignments. This ran under four category-limit settings (none, limit on all, limit on one category, limit on an unused category).

**18,840 probes, 0 differences.** Rolled-back policies also matched the originals.

**Two differences that the comparison did not cover**, confirmed directly:

| Case | Old | New | Assessment |
|---|---|---|---|
| Photographer inserts their own pending profile with `RETURNING` | Refused | Succeeds | Same row they could already insert. No access to other data |
| Photographer changes their own `user_id` with the guard trigger disabled | Allowed by RLS | Refused by RLS | Stricter. The guard trigger blocks it in both |

So the comment in 0056, "No access rule changes", is very slightly inaccurate.

**By area:**

| Area | Result |
|---|---|
| Anonymous | Same rows visible and same writes refused. `anon` has no `BYPASSRLS`; it was only removed from policies it could never pass |
| Authenticated and customers | Unchanged |
| Photographer ownership | Unchanged. Ownership is still `photographers.user_id = auth.uid()`, evaluated once per statement |
| Admin | Unchanged. Still `is_admin()` |
| Category limits | Unchanged with and without limits |
| Other roles | `postgres` and `service_role` bypass RLS. No policy outside `public` depends on these tables (only two `cron` policies exist) |

**One new dependency to remember.** The category-limit shortcut reads `photographer_category_limits` as the visitor. If anyone later restricts read access to that table, the limit would silently stop applying. Today `anon` can read it, locally; the pre-check verifies this in production (rows 10 and 11).

## 4. The 122 RLS tests: what they miss

All 122 pass with both old and new policies. They do not cover:

- Rejected and inactive photographers.
- Adding phones, portfolio segments or services to another photographer.
- Deleting another photographer's images.
- Whether child rows are cleaned up when an owner deletes a package or removes a service.
- Policies on `contact_messages`, `contact_leads`, `site_settings`, `team_members`, `sponsored_placements`, `ranking_rules`, `package_rank` and category-limit writes.
- A signed-in photographer with no profile.
- A limit set on only some categories.
- The rank trigger: a reply must not recompute, a rating change must.

The comparison in section 3 covers all of these except the rank trigger, which was checked once by timing (reply 2,591 ms to 20 ms). The comparison is a one-off script, not part of the repository's tests.

## 5. Indexes

| Index | Change | Assessment |
|---|---|---|
| `packages_admin_list_idx` ((status = 'pending_review') DESC, updated_at DESC, id DESC) | New | Matches the admin packages ordering exactly |
| `portfolio_images_updated_idx` (updated_at DESC, id DESC) | New | Matches the unfiltered portfolio list |
| `portfolio_images_status_updated_id_idx` (status, updated_at DESC, id DESC) | New | Matches the filtered list |
| `service_reviews_submitted_idx` (submitted_at DESC, id DESC) | New | Matches the unfiltered review list |
| `portfolio_images_status_updated_idx` (status, updated_at DESC) | Removed | Fully covered by the three-column index, which is created first in the same transaction |

No new name clashes with an existing index locally. Minor: the Drizzle schema declarations may generate `DESC NULLS LAST` where the SQL uses the default `NULLS FIRST`. This matters only if `drizzle-kit generate` is ever used to produce a migration.

## 6. Locking risks

Each migration file runs in its own transaction, so locks are held until that file finishes.

| Lock | Tables | Effect |
|---|---|---|
| `ACCESS EXCLUSIVE` | 25 tables with altered policies, including `photographers`, `packages`, `services`, `cities`, `states` (0056); `portfolio_images` (index drop, 0057) | Reads and writes wait |
| `SHARE` | `packages`, `portfolio_images`, `service_reviews` (index builds) | Writes wait |
| `SHARE ROW EXCLUSIVE` | `service_reviews` (trigger) | Writes wait |

- **Stalls.** `lock_timeout` is 5 s for each lock wait, not for the whole file. While the migration waits for a busy table, new queries on tables it already locked queue behind it.
- **Deadlock.** 0056 locks many tables one after another, so it can deadlock with a query that joins them in another order. PostgreSQL then cancels one of the two: either a visitor's query or the migration. A cancelled migration leaves nothing behind and can be retried.
- **Duration.** Expected to be well under a second if production is small. **Not verified**: production sizes could not be read. Local sizes (about 45 packages, under 350 kB per table) are not production sizes.
- **Advice.** Push at a quiet hour. If `packages`, `portfolio_images` or `service_reviews` turn out to be large, create the indexes `CONCURRENTLY` by hand first.

## 7. Backup and rollback

**Backup: unknown** (blocker B3). Do not assume point-in-time recovery exists.

Neither migration modifies data, so the rollback SQL is the main recovery route. A database restore would be a last resort, and it loses writes made after the restore point. Before pushing, take a logical copy and keep it outside the repository, because the data file holds personal information:

```
npx supabase db dump --linked -f <outside-repo>/schema.sql
npx supabase db dump --linked --data-only -f <outside-repo>/data.sql
```

**Rollback SQL review** (`supabase/rollback/0056_0057_rollback.sql`):

| Part | Restores | Verdict |
|---|---|---|
| `SET lock_timeout` | Same protection as the migrations | Correct |
| 21 admin policies and 3 insert/own-read policies `TO public` | Original roles | Correct |
| 8 owner policies | `is_photographer_owner()` expressions, `TO public` | Correct |
| 4 `is_admin()` policies | Unwrapped expressions; original roles (`contact_leads`, `contact_messages` stay `authenticated`) | Correct |
| 2 public-read policies | Original category-limit expression | Correct |
| Drop 4 indexes, recreate the old one | Original indexes | Correct |
| Trigger | `AFTER INSERT OR UPDATE OR DELETE` | Correct |
| `ALTER FUNCTION ... RESET work_mem` | Original setting (`search_path` only) | Correct |

**Procedure gap.** `supabase db query -f` rejects files with several statements, so the file cannot be run that way. Use one of:

1. **Preferred:** copy the file into a new migration, `0058_revert_0056_0057.sql`, and push it. History stays accurate and no repair is needed.
2. Paste it into the Dashboard SQL editor as one transaction, then run `supabase migration repair --status reverted 0056 0057 --linked`. Also remove the two migration files, or the next push applies them again.

## 8. Production checks to run after login (all read-only)

```
npx supabase projects list
npx supabase migration list --linked
npx supabase db query --linked -f supabase/rollback/0056_0057_prod_precheck.sql
npx supabase db push --linked --dry-run
npx supabase backups list --project-ref fcevkkmtxcdrjrefeuqn
```

Expected pre-check values:

| Row | Expected |
|---|---|
| 02 last migration | `0055` |
| 03 policy count | `60` |
| 04 policy fingerprint | `07887dd3427d568ad211fdf26b39c14e` (may differ on another PostgreSQL version; then compare policies one by one) |
| 05 objects not owned by `postgres` | `0` (otherwise `ALTER POLICY` or `ALTER FUNCTION` can fail) |
| 06 review trigger | `AFTER INSERT OR DELETE OR UPDATE ON public.service_reviews` |
| 07 rank function setting | `search_path` only |
| 08 old portfolio index | present |
| 09 new index names already present | `0` |
| 10 category limits | 5 rows |
| 11, 12 read privileges | `true` |
| 14 transactions older than 1 minute | `0` |

**GO** when: the dry run lists only 0056 and 0057, the pre-check matches, sizes are small (or indexes are pre-built), and you have a backup or a logical dump.

## 9. Application compatibility

| Combination | Status |
|---|---|
| Old code, new database | Benchmarked functions returned the same data with 0056; 0057 changes only indexes and trigger conditions |
| New code, new database | Type check, build and database tests passed |
| New code, old database | Compatible by reading the code (no new tables, columns or functions); not run |

The migrations can be pushed without deploying the code.

## 10. Outstanding test failures

| Suite | Could it hide a problem with these migrations? |
|---|---|
| `test-reviews` | It covers review access, but fails identically with the old policies (written for moderation removed in 0049). Review access is covered by section 3 |
| `test-seo`, `test-public` | They exercise anonymous pages. Stale as committed, and not compared with the original code. Anonymous access is covered by section 3, but page rendering is not fully verified |
| `test-cms` (1 check) | No. `og` is missing from a reserved-slug list in the application |
| `test-auth`, `test-uploads`, `test-forms`, browser suites | Not run. After the push, sign in as a photographer and as an admin, upload one portfolio image and edit one package |
