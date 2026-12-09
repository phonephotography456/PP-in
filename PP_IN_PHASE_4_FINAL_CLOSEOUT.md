# PP.In Phase 4: Final Close-out

Date: 2026-12-08. Read-only review: no application code, migration, data or setting was changed. This document is the only file written. No test was re-run; test results are those of the Phase 4 implementation run. Nothing was committed or pushed. Production was not accessed.

Labels used: **Fact** (seen in this repository or in a test run), **Assumption** (not verified), **Decision** (needs your approval).

## 1. Recommendation

**Close Phase 4**, with the open items below carried forward. The code work is complete and no open item is a known defect that blocks Phase 5.

- **Phase 5 can start** when you approve it.
- **Production launch is not cleared.** Backup and restore are unverified (DB-041), and migrations `0040` to `0042` are not applied.
- Closing Phase 4 does not mean production is verified.

## 2. Final status of findings

| Status | Findings |
|---|---|
| Fixed in Phase 4 (local only) | DB-009, DB-013, DB-015, DB-023 |
| Fixed before Phase 4 | DB-040 |
| Reviewed, no change | DB-006, 007, 008, 010, 011, 012, 014, 016, 017, 019, 020, 021, 022, 027, 030, 032, 036, 037, 039 |
| Open: decision | DB-001, DB-002, DB-025, DB-038, POT-006 |
| Open: production verification | DB-028, DB-031, DB-034, DB-041 |
| Documented | DB-042 |
| Informational | DB-003, 004, 005, 018, 024, 026, 029, 033, 035 |

### Corrections to the Phase 4 implementation report

1. It said no application query reads `packages.price`. No code uses the value, but **the application writes it** and **two full-row selects fetch the column** (see DB-002).
2. It said a connection error "ends part of the run" in `test-public`. The `ECONNREFUSED` occurs in the **cleanup step**, after the checks. No check was skipped because of it. It does mean the suite can leave its fixtures and temporary admin behind.

## 3. Decision register

### DB-001: migration history

**Facts**
- The proposal is to replace 43 migration files with one baseline made from a schema dump, and to rewrite the recorded history to match.
- All 43 apply in order to an empty database. This is not an installation defect.
- The history contains a renamed table, a dropped table and functions replaced several times.

**Benefit:** easier reading, slightly faster fresh installs. No runtime benefit.

**Risks**
- A schema-only dump can omit grants, ownership, default privileges, the `auth.users` trigger and rows inserted by migrations. Losing any of these can weaken security without an error.
- Repairing remote history wrongly can make the CLI re-apply or skip migrations in production.
- `test-pricing.mjs` reads `0011_package_base_offer_price.sql` directly and would break.

**Recommendation:** do not do it now. Revisit only after backups are proven and production is verified to match the repository.

**Decision:** approve "leave history as is".

### DB-002: the old `price` column

**Facts: live references**

| Where | Reference |
|---|---|
| `src/db/schema/packages.ts:33, 60` | Column `NOT NULL`, check `packages_price_positive` |
| `src/app/photographer/(panel)/actions.ts:349` | Writes `price` when a package is created |
| `src/lib/public.ts` (`getProfileService`) | `select()` of all package columns |
| `src/lib/photographer.ts:118` | `select()` of all package columns |
| Database function `sync_package_prices` (`0011`) | Reads and writes `NEW.price` / `OLD.price`; also fills `base_price` and `offer_price` |
| `scripts/seed-dev.mjs` | Inserts and updates `price` |
| `scripts/test-pricing.mjs`, `test-photographer.mjs`, `test-forms.mjs` | Assert behaviour of `price` |
| `scripts/test-rls.mjs`, `test-reviews.mjs`, `test-database.mjs`, `test-cms-browser.mjs` | Set `price` in fixtures |

Historical references that need no change: `0000`, `0009` (that function was replaced by later migrations), `0011`. Reports that mention it: `INFRASTRUCTURE_AUDIT_REPORT.md`, `PERFORMANCE_AUDIT_REPORT.md`, the Phase 4 audit and implementation report. The `price` in search filters, URLs and JSON-LD is a different thing and uses `offer_price`.

**Assumption:** nothing outside this repository (a report, export or direct API client) reads the column. This cannot be checked from the code. Note that signed-in and anonymous clients can reach `packages` through the Supabase API.

**Recommendation: removal is not safe as a single step.** Dropping the column first breaks the two selects and every package insert or update (the trigger). If wanted, do it in two releases:

1. Remove `price` from the Drizzle schema and the insert. Make no database change; the trigger keeps filling the column. Deploy.
2. Later migration: rewrite `sync_package_prices` without `price`, then drop the column (the check constraint goes with it). Update the scripts in the same change.

The gain is small. Doing nothing is also reasonable.

**Decision:** schedule the two-step removal, or keep the column. Recommended: keep until after launch.

### DB-025: reviews when a photographer is deleted

**Facts**
- Deleting a `photographers` row deletes all its reviews: in the trigger function and again through the `ON DELETE CASCADE` foreign key.
- The application has no photographer-delete action. The row-level policies allow deletion only to an admin; there is no owner delete policy. Direct database access can also delete.
- No foreign key links `photographers.user_id` or `service_reviews.reviewer_user_id` to `auth.users`. **Deleting the login account in Supabase deletes neither.** The photographer profile stays, and stays public if approved.
- Reviews store a snapshot of the reviewer's name.
- The brief says deactivation must not erase photographer records or historical package data. It says nothing about deletion.

| Option | Consequence |
|---|---|
| Delete (current) | Simple. Irreversible. Customers' content and the moderation record are lost. |
| Anonymise | Needs a nullable `photographer_id`, a different foreign key, changes to the trigger, queries, RLS and admin screens. Must define what is anonymised: removing the reviewer name is a different aim from detaching the photographer. |
| Retain, deactivate the photographer | No schema change. Profile and reviews are hidden publicly because the photographer is not approved. Data, including contact details, is still held. |

**Recommendation:** treat **deactivation (`status = inactive`) as the only normal way to remove a photographer**, and do not delete rows. Handle a legal erasure request as a separate, manual, backed-up procedure. When an account must be removed, deactivate the profile as well, because deleting the login alone leaves it public.

**Assumption:** any legal duty to erase personal data has not been assessed. That needs your judgement or legal advice.

**Decision:** deactivate only (recommended), keep hard delete, or fund anonymisation.

### DB-038: old `inactive` rows are never archived

**Facts**
- Photographers, packages and portfolio images can be `inactive`. Such rows are kept indefinitely.
- Inactive packages cannot be deleted by their owner (`0027`). Inactive portfolio images do not count towards the 50-image limit, so their number is not bounded by it.
- The brief requires that deactivation does not erase records or history.
- No size or growth measurement from production exists.

| Option | Consequence |
|---|---|
| Keep everything | Matches the brief. Storage grows slowly. |
| Archive to separate tables | New jobs, schema and restore paths; history screens must read both places. |
| Purge after N years | Irreversible; conflicts with the brief unless you change the rule; stored image files need separate cleanup. |

**Recommendation:** keep everything. Check table and bucket size periodically, and reconsider when there is a measured cost or performance problem.

**Decision:** approve "keep, no archival".

### POT-006: what is the limit?

**Facts, in order**
1. The blueprint asks for support for **multiple** smartphone devices per photographer. It gives no maximum.
2. The limit `MAX_SMARTPHONES = 2` is in application code. Git history first shows it in commit `b96bb5d` (2026-11-29).
3. The Phase 1 audit defines POT-006 as the limit of 2 on `photographer_phones`, with a possible race. Its mention of a "DB check" is wrong: the Phase 1 discovery found no database limit, and none was found now.
4. The Phase 4 audit does not contain POT-006. The "phone-number length" description comes from the Phase 4 remediation request.

**Conclusion:** by the audit evidence, POT-006 means **at most 2 smartphone models per photographer**, not phone-number length.

**Assumption:** the value 2 was your intended product rule. No document records that decision.

**Separate matter, contact numbers:** the application accepts only 10 digits starting 6-9; the columns are `varchar(20)` with no format check. No finding asks for more.

**Decision:** is the maximum of 2 permanent? If yes, a later migration can enforce it with a trigger and advisory lock, after checking existing rows. Deactivated models count towards the limit. If no, nothing is needed.

## 4. Production verification checklist

None of these can be closed from code. All need production access. The queries below only read.

| ID | Check | Evidence needed to close | Risk if left open |
|---|---|---|---|
| DB-041 | Backups, PITR, restore | See below | Permanent data loss; unknown recovery time |
| DB-028 | Role trigger exists | `select tgname, tgenabled from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;` shows `assign_default_role_trigger` enabled; one test sign-up of each account type gets the right role | New accounts get no or wrong role |
| DB-031 | Ownership | `select relname, pg_get_userbyid(relowner) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','S','v');` and the same for `pg_proc.proowner`: every object owned by `postgres` | A later migration cannot alter or revoke on an object |
| DB-034 | Connection capacity | Pooler limit, database connection limit, expected maximum app instances (each opens up to 5), and pooler metrics under a load test | Connection errors under load |

### DB-041: backups and restore

Record all of the following, with the date and who checked:

1. Supabase plan, backup frequency and retention.
2. Whether PITR is enabled, and its window.
3. Agreed targets: how much data you can lose, and how long you can be down.
4. **A successful restore into a separate project**, not over production, including:
   - measured restore time;
   - row counts for `photographers`, `packages`, `service_reviews` and `auth.users`;
   - policies, triggers, grants and the `auth.users` trigger present;
   - one login and one public page working against the restored copy.
5. Image files: database backups do not contain R2 objects. State how the bucket is protected against deletion or overwrite.
6. Where the Auth settings and environment configuration are recorded, since a database restore does not recreate them.

**A configured backup that has never been restored does not close DB-041.**

## 5. Migrations: order, dependencies, deployment

### Order

| File | Changes | Depends on |
|---|---|---|
| `0040_photographer_location_set_once.sql` | Replaces `guard_photographer_privileged_columns` | `0039` |
| `0041_drop_redundant_indexes.sql` | Drops 13 indexes | The covering indexes from `0000`, `0001`, `0032` |
| `0042_photographer_delete_without_alter_table.sql` | Replaces `cascade_photographer_deletion` | The `app.cascade_delete` check in `validate_package_image_count` (`0010` onwards) |

The three are independent of each other and apply in numeric order.

**Application dependency:** the uncommitted application code lets a photographer with no saved city add one after setup. Without `0040` the database rejects that. **Apply `0040` before or with the application release.** `0041` and `0042` do not require an application change, and the new queries do not require them.

### Production sequence (not executed; needs your approval)

**Assumption:** production history matches the repository through `0039`, as project notes from 2026-11-29 say.

1. Prove a backup and restore (DB-041).
2. Run `supabase migration list --linked`. Expected pending: exactly `0040`, `0041`, `0042`. Stop if different.
3. Before `0041`, confirm each covering index exists in production (`pg_indexes`). If one is missing, dropping the narrower index loses coverage.
4. Run `supabase db push --linked --dry-run`, then push.
5. Deploy the application.
6. Check: package listing, profile page, photographer location save, and the catalog contains the new function bodies.

`0038` shows as modified in the working tree. Project notes say that version is what production ran. Confirm and commit it, so the repository matches production.

### Risks and rollback

| Migration | Risk | Rollback |
|---|---|---|
| `0040` | Changes who can edit location. With the old application, changing a city midway through setup is rejected. | New migration restoring the function from `0039`. Locations saved meanwhile remain. |
| `0041` | Brief exclusive lock per table; fails after 5 s if blocked. A slower query is possible on real data. | Create the indexes again (definitions in the file header). No data effect. |
| `0042` | Low: one function, same deletions. | New migration restoring the function from `0005` with the pinned `search_path`. |

Roll back by adding a new migration. Do not edit or remove applied files.

## 6. Test status

### Passing (local, disposable database)

`tsc`, build, lint (0 errors, 25 warnings), `npm test` 143, `test-security` 70, `test-photographer` 46, `test-reviews` 36.

### Failing, not fixed

| Suite | Result | Failing checks | Known |
|---|---|---|---|
| `test-cms` | 53 pass, 1 fail | Reserved slugs cover every top-level route: `auth` | Also failing in Phase 3 |
| `test-public` | 113 pass, 2 fail, cleanup error | Portfolio `?service=wedding` videos, photos, reviews order; portfolio `?service=birthday` video and 8 photos | Same with the original `public.ts`. Cause unknown. |
| `test-seo` | 198 pass, 3 fail | City+service canonical links; hub links pointing at non-indexable pages; JSON-LD seed placeholder images | Same with the original `public.ts`. Cause unknown. |

These may be stale tests or real defects in the portfolio and SEO pages. This has not been established.

### Skipped or not run in Phase 4

| Suite | Reason | Last known |
|---|---|---|
| `test-admin` (review moderation section) | No reviews in the database; 11 other checks passed | Phase 3: 12 pass |
| `test-auth` | Not run | Phase 3: fails at forgot-password |
| `test-forms` | Not run | Phase 3: 2 pass, 2 fail, then stops |
| `test-cms-browser`, `test-reviews-browser` | Need seed data; `seed:dev` fails on `packages_offer_price_min` | Never completed in Phase 3 |
| `test-uploads` | Needs a real R2 bucket | Not run |

### Coverage gaps

- No end-to-end result for authentication, photographer forms or uploads on the current code.
- No concurrency test, including for the smartphone limit.
- No load test; performance figures use synthetic data.
- No test against production data, and no migration rehearsal on a copy of it.

## 7. Other open items

- **Rotate `SENDPULSE_SMTP_PASS`.** It was printed into session output in Phase 3 and again in Phase 4. Rotation is not confirmed.
- All phase work since commit `b96bb5d` is uncommitted. Review and commit it before Phase 5 adds more changes.

## 8. Decisions needed

| # | Decision | Recommendation |
|---|---|---|
| 1 | Close Phase 4 with the open items carried forward | Yes |
| 2 | DB-001: leave migration history unchanged | Yes |
| 3 | DB-002: keep or remove `price` | Keep until after launch |
| 4 | DB-025: how photographers are removed | Deactivate only |
| 5 | DB-038: archival | None for now |
| 6 | POT-006: is 2 smartphone models a permanent maximum | Your product call; enforce in the database only if yes |
