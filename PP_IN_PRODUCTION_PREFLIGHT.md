# PP.In: production readiness preflight

Date: 2026-12-15 (fourth pass: final migration preflight, section 13). Written for: you, the PP.In owner, before the production migration and launch.

**Status: migrations 0056 to 0059 are APPLIED to production (section 17, 2026-12-15 08:20 UTC). The application code is NOT deployed yet and is a separate approval. Launch remains NO-GO (section 11).**

Production was read through the Supabase CLI with SELECT-only queries, `migration list`, `backups list` and `db push --dry-run`. **Nothing was written, applied, deployed, committed, pushed or staged. No credential value and no personal data were read out** (only counts, names of objects and sizes).

Evidence tags: **[P]** read from production in this pass; **[V]** verified locally in this pass; **[R]** observed earlier in this working session; **[H]** from an earlier written report, not re-checked.

## 1. Status summary        

| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | Supabase access, project `fcevkkmtxcdrjrefeuqn` | **PASS** | Project list shows **PP.IN**, ref `fcevkkmtxcdrjrefeuqn`, `linked: true`; the CLI connected as `postgres` [P] |
| 2a | PostgreSQL version | **PASS** | 17.12, identical to the local database [P] |
| 2b | Migration history | **PASS** | 56 rows, `0000` to `0055`, all matching the local files [P] |
| 2c | 0056, 0057, 0058, 0059 pending | **PASS** | Remote column empty for exactly these four [P] |
| 2d | pg_cron installed, 1.5 or later | **PASS** | pg_cron **1.6.4** (supports the `30 seconds` schedule) [P] |
| 2e | Ranking job | **PASS** (as expected) | `process-package-rank` does not exist yet; 0058 creates it. One older job exists and is kept (section 3) [P] |
| 2f | Pre-check SQL (16 rows) | **PASS** | Every row matches the expectation, including the policy fingerprint (section 3) [P] |
| 2g | Migration prerequisites | **PASS** with notes | Section 3 |
| 3 | Roles and permissions | **PASS** | Section 4 |
| 4 | Capacity, indexes, locks | **PASS** | Database is 14 MB; no long transactions or waiting locks (section 5) |
| 5a | Logical backup and restore test | **PASS** | Encrypted dump taken 2026-12-15 07:46 UTC and restored into an isolated PostgreSQL 17.12 with no network; data and structure match production (section 6) |
| 5b | Supabase backups and point-in-time recovery | **FAIL** (not blocking the push) | `backups: []`, `pitr_enabled: false`. The only recovery point is the logical backup in 5a |
| 6 | Dry run | **PASS** | Lists exactly 0056, 0057, 0058, 0059, in that order [P] |
| 7 | Git release review | **PASS** (inspection) | Working tree unchanged: 48 modified, 24 untracked, none staged (section 9) |
| 8 | Vercel, Cloudflare, R2, SMTP | **Mostly unverified** | Section 10; unchanged since the first preflight |

## 2. Production state (read-only)

| Item | Value [P] |
|---|---|
| Server | PostgreSQL 17.12; region `ap-northeast-1` |
| Migrations | 56 applied, `0000` to `0055`; `0056` to `0059` pending |
| Size | 14 MB in total; largest tables: `photographers` 240 kB, `packages` 192 kB, `blog_posts` 168 kB, `service_reviews` 144 kB |
| Row counts before the push (record for the after-check) | photographers 24, packages 74, reviews 1, services 17, auth users 29 |
| Tables, RLS | 26 public tables, none without row-level security; 60 policies |
| Extensions | `pg_cron` 1.6.4, `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp` |

## 3. Pre-check result against expectations

| Row | Expected | Production [P] | Result |
|---|---|---|---|
| 01 server version | n/a | 17.12 | PASS |
| 02 last migration | `0055` | `0055` | PASS |
| 03 policy count | 60 | 60 | PASS |
| 04 policy fingerprint | `07887dd3427d568ad211fdf26b39c14e` | identical | PASS: production policies equal the local policies the migrations were tested against |
| 05 objects not owned by `postgres` | 0 | 0 | PASS: `ALTER POLICY` and function changes will not hit an ownership error |
| 06 review trigger | `AFTER INSERT OR DELETE OR UPDATE` on `service_reviews` | same | PASS |
| 07 rank function setting | `search_path` only | same | PASS |
| 08 old portfolio index | present | present | PASS |
| 09 new index names already present | 0 | 0 | PASS |
| 10 category limits | 5 rows | 5 rows, **1 with a limit** | PASS, see note 1 |
| 11, 12 read privileges | true | true, true | PASS |
| 14 transactions older than 1 minute | 0 | 0 | PASS |
| 15 pg_cron installed | true | true | PASS |
| 16 0058 objects already present | 0 | 0 | PASS |

**Discrepancies and notes**

1. **One category has a service limit set.** The 0056 policies skip the limit function only when no limit exists, so here they keep calling it. Behaviour is unchanged; the performance saving is smaller. Not a blocker.
2. **An older cron job exists:** `refresh-package-rank`, schedule `30 18 * * *`, active (from 0055, a nightly refresh so "new" photographers age into Level 1). 0058 and 0059 do not touch it. It will keep running beside the new `process-package-rank` job (30 seconds). That is harmless: a full recalculation once a day. Leave it.
3. `service_reviews` shows about 0 rows in table statistics but holds 1 (stale statistics). Irrelevant.
4. The pre-check file covers 0056 to 0058 only. These extra checks (all run, all read-only) covered 0059: pg_cron version, job list, `app_private.rank_state` and the new functions absent, role and grant details.
5. Production data is tiny (74 packages). The measured speedups (local, synthetic data) will be small here; the migrations matter for growth.

**0059 prerequisites [P]:** pg_cron 1.6.4 (needs 1.5 or later); `postgres` can use the `cron` schema and create objects in `app_private`; `refresh_package_rank()` is a `SECURITY DEFINER` function owned by `postgres` with `search_path` pinned. None of the new objects (`app_private.rank_queue`, `rank_state`, `rank_due_in()`, `process_package_rank()`, `process_package_rank_cron()`, `my_photographer_reviews_page`) exist yet.

## 4. Roles and permissions [P]

- `postgres`: not a superuser, `bypassrls` true, can log in; it is a member of `anon`, `authenticated` and `service_role` (can `SET ROLE` to them, as the app does).
- `anon`, `authenticated`, `service_role` cannot log in directly; `authenticator`, `pgbouncer`, `supabase_admin` log in as usual.
- Only `service_role` can execute `refresh_package_rank` and `refresh_package_rank_trigger` today. The new `process_package_rank()` is granted to `service_role` only, with nothing for `anon` or `authenticated`.
- **App role:** the live connections from the app side come through the Supavisor pooler as `postgres` (8 idle pooled connections). So the application runs as `postgres` and can run the ranking job. This is inferred from the connection list, not from the Vercel settings.
- `postgres` cannot be affected by `ALTER POLICY` ownership problems (check 05 = 0).

## 5. Capacity and migration lock risk [P]

- Largest table is 240 kB. Index builds and `ALTER POLICY` take milliseconds.
- No transaction older than 30 seconds, no session idle in a transaction, no waiting locks, no prepared transactions. Only the CLI session was active.
- The migrations set `lock_timeout = 5s`, so a blocked statement fails fast and rolls its file back instead of queueing behind traffic.
- Statement timeout is 2 minutes.
- Locks: `0056` takes brief exclusive locks on 25 tables; `0058` briefly blocks writes to `packages`, `photographers` and `service_reviews`. With this data size the window is well under a second. Push at a quiet hour anyway.
- Indexes: the old `portfolio_images_status_updated_idx` is present and is replaced by `0057`; the four new index names are absent.

## 6. Backup and recovery

### 6.1 Supabase backups: FAIL (not blocking)

`npx supabase backups list` [P]: `walg_enabled: true`, **`pitr_enabled: false`, `backups: []`**. The platform has no backup and no point-in-time recovery for this project. I cannot see the plan from the CLI. Turning on daily backups and point-in-time recovery is a plan and billing decision for you, and it is recommended before launch.

### 6.2 Logical backup and restore test: PASS

**Backup** (taken 2026-12-15 07:46 UTC with `supabase db dump`, read-only):

| File | Bytes | SHA-256 of the encrypted file | SHA-256 of the decrypted content |
|---|--:|---|---|
| `roles.sql.enc` | 400 | `16007721bc2c2d769107ead10383af825b8ee71b7ebc2a93f07899d25758df0e` | `168a95a9…c2308` |
| `schema.sql.enc` | 172,000 | `30d5509d75e636a76aaac4d7e45e01086c0a027828af9984988d97a940be4058` | `683c606f…1a5f` |
| `data.sql.enc` | 415,024 | `b799614484acbcc9ea47d992bc22f92ff3971c44a72100f6a7f557e77866cf20` | `fda79a65…da77` |
| `acl.sql.enc` | 33,184 | `032d987a5609a7749be11503bdf1be1dd227cb87c882dd04853edac63796d20c` | `95a266c2…9da` |

- **Location:** `C:\Users\shubi\PP-In-Backups\pp-prod-2026-12-15\` (with `MANIFEST.txt`: hashes, contents, restore steps). Outside the repository and outside OneDrive; the folder is limited to your Windows account.
- **Encryption:** AES-256-CBC with PBKDF2 (600,000 iterations). The random key is in `C:\Users\shubi\PP-In-Backups-Key\pp-prod-2026-12-15.key`, a different folder with the same restriction. **Copy that key file into a password manager and keep a second copy of the backup folder on another device. Without the key, the backup cannot be opened.** I never printed the key.
- **No plaintext file was written.** The dump streamed straight into the encryption; each file decrypts to exactly the recorded hash.
- **Contents:** schemas `public`, `app_private`, `auth`, `supabase_migrations`: 55 tables, 136 indexes, 46 functions, 47 triggers, 60 policies, constraints, sequences, types and the view; all data (24 photographers, 74 packages, 17 services, 1 review, 29 auth users with their identities, sessions and tokens, 56 migration rows); custom roles.
- **Extra file `acl.sql`:** I found that the CLI dump alone does not carry every permission exactly (a restore ended with extra grants from the image's defaults, which would undo your earlier revokes). `acl.sql` is generated from the production catalog (SELECT only): 105 REVOKE and 262 GRANT statements for schemas, tables, views, sequences, functions and columns in `public` and `app_private`. After applying it, permissions match.
- **Not included:** R2 images, the platform schemas (`storage`, `realtime`, `vault`, `graphql`, `extensions`), `auth.schema_migrations` (platform-managed), and the cron job definitions. The one existing job is written in the manifest.

**Restore test**

- **Isolation:** a throw-away container from the same image family, PostgreSQL **17.12**, started with **no network** (`--network none`, no published ports). An outbound connection test failed with "Network unreachable". The restored database has no `pg_cron` and no `cron` schema, so no scheduled job exists or can run; no mail service or other integration exists in it; no function in `public` or `app_private` calls the network extension.
- **Restore log:** schema 0 errors, data 0 errors, privileges 0 errors. One error in the roles file: a setting for the platform's realtime role, which that image does not have (harmless).
- **Data comparison** (production via SELECT only, against the restored copy; exact count and a content fingerprint per table, run in the same time zone and settings): **every table in `public`, `app_private`, `auth` and `supabase_migrations` is identical in row count and content.** Examples: photographers 24, packages 74, services 17, reviews 1, auth users 29, auth identities 30, package ranking 74, migrations 56. The one table that differs is `auth.schema_migrations` (85 rows in production, 0 restored): the CLI leaves it out by design because the platform manages it.
- **Object comparison:** identical fingerprints for columns, indexes, functions, triggers, policies (60, same fingerprint as the pre-check), enum types, views, sequences, row-level-security flags, owners, table, column, function and schema privileges. **Two harmless differences:** two CHECK constraints (`contact_leads_channel_check`, `team_members_role_check`) print as `ANY (ARRAY[('a')::text, …])` instead of `ANY ((ARRAY['a'::varchar, …])::text[])`, which PostgreSQL does this on any dump and restore, with the same meaning; and the public schema's privilege list holds the same six entries in a different order.
- **Behaviour test on the restored copy:** the ranking function ran and reproduced the same order; its fingerprint equals production's; `anon` is refused on `contact_leads`.
- **Cleanup:** the restore container and its volume were removed, and the temporary query and result files were deleted. The encrypted backup, its manifest and the key were kept.

**Residual risks:** (1) Disk-level encryption of this PC could not be confirmed (needs administrator rights), so the protection is the file encryption plus the folder restriction; the temporary restored database lived inside Docker's storage until it was removed, and deleting it does not scrub the disk. (2) Only one copy exists on this PC. (3) The dump is a point in time; it was taken before the migrations and before any later writes.

**Rollback if the migrations misbehave:** `supabase/rollback/0059_rollback.sql`, `0058_rollback.sql` and `0056_0057_rollback.sql` restore the previous functions, triggers and policies (the migrations change no data). The backup is for the worst case. The 0059 rollback has not been rehearsed against a production copy.

## 7. Dry run [P]

`npx supabase db push --linked --dry-run`: "Would push these migrations": `0056_rls_policy_performance.sql`, `0057_list_indexes_rank_triggers.sql`, `0058_rank_queue_review_pages.sql`, `0059_rank_min_interval.sql`. Exactly four, nothing else. Not pushed.

## 8. Recommended sequence and decision

**Migration sequence (after section 6 is done and you give the go-ahead at that moment)**

1. Re-run `npx supabase migration list --linked` and the pre-check; values unchanged.
2. Backup: done (section 6.2). Take a fresh dump again just before the push if anything changed in production meanwhile; record row counts (photographers 24, packages 74, reviews 1, services 17, auth users 29).
3. Quiet hour. `npx supabase db push --linked --dry-run` once more: exactly 0056 to 0059.
4. `npx supabase db push --linked`. Each file is its own transaction; on any error stop and report (the earlier files stay applied, the failing file is undone).
5. Verify: `migration list` matches through 0059; `select jobname, schedule, active from cron.job;` shows `process-package-rank` at `30 seconds` and `prune-cron-history`, both active, beside `refresh-package-rank`; the queue returns to 0 within a minute; policy count is still 60; row counts equal the "before" counts.
6. Deploy the new code straight after (it needs `my_photographer_reviews_page` from 0058). Until then the old live code runs against the new database: by reading the code this works, but it was never run.
7. After deploy: `/api/health` 200; admin, photographer and reviewer sign-in; one price change and one review show a new order within about a minute; one upload and one package copy against real R2.

**Decision**

- **Migration push: GO, subject to your explicit approval at that moment.** Every prerequisite passed, the dry run lists exactly the four migrations, and a restore-tested, encrypted logical backup exists. Point-in-time recovery is still off; enabling it first is recommended but is your decision.
- **Launch: NO-GO.** See sections 10 and 11.

## 9. Git release review (unchanged from the first pass) [V]

- Branch `main`, last commit `91a7cbd` "30" (2026-12-12). 48 modified tracked files and 24 untracked entries; nothing staged; no stash. Whether `main` is ahead or behind the remote was not checked (needs a fetch).
- Your own edits to preserve: `next.config.ts` and `src/db/index.ts` are untouched.
- The GitHub repository was public as of 2026-12-09 [H]. Eleven ignored scratch files in the project root contain credential-like words (`seed-credentials.local.json`, `cookies.txt`, `login*.json`, `register_admin*.json`, `create_admin.sql`, `create_customer.sql`, `create_photographer.sql`); values not read. A pattern scan found secret-shaped values only in `.env.local` (ignored). Run gitleaks before any commit. Move the scratch files out of the folder.
- `vercel.json` (region `hnd1`) is ignored by Git (`/*.json`), so a Vercel build from the repository does not see it. `.vercel/project.json` links the folder to project `pp-in`.
- `.env.local` uses the same R2 bucket as the live site [H]; use separate credentials locally.

## 10. Production configuration (not re-checked in this pass)

| Item | Last known state |
|---|---|
| Vercel | Project `pp-in`. Live site ran old commit `b96bb5d` on 12-09 (none of Phases 2 to 6 or the database work). Deploys on push; `main` unprotected; owner team not established; production variables unconfirmed [H] |
| Cloudflare | In front of Vercel. Cache rules "prepared, not applied"; origin protection not established [H] |
| R2 | One bucket serves the live site. 8 test images written by mistake on 12-14 were deleted and verified. `scripts/test-r2-live.mjs` passed 10 of 10 on local S3 storage, never on a separate R2 test bucket [R] |
| SMTP (SendPulse) | Password rotation outstanding [H] |
| Monitoring | No uptime monitor and no proven production error alert as of 12-09 [H] |
| Indexing | Live site sends `noindex` until launch [H] |
| CI | Workflow files tracked; no GitHub run recorded [H] |

## 11. Outstanding risks

**Blocks the migration push:** nothing (the backup is done). Recommended first: turn on daily backups and point-in-time recovery, and copy the backup key and a second copy of the backup off this PC (section 6.2).

**Blocks launch:** (2) live code far behind and deployed on every push, `main` unprotected; (3) no uptime monitor or proven alert; (4) SMTP password not rotated; (5) everything uncommitted, CI never run on GitHub; (6) Cloudflare cache rules and origin protection unapplied; (7) real R2 test not run.

**High:** (8) timeouts above about 25 concurrent uncached visitors on one app process; (9) credential-bearing scratch files near a public repository; (10) local `.env.local` shares the live R2 bucket; (11) the app runs as `postgres`, which bypasses row-level security by design; (12) `vercel.json` not tracked.

**Medium:** (13) after a failed recalculation only the database job retries; (14) streamed pages answer HTTP 200 with an error page on a database timeout, so uptime checks must use `/api/health`; (15) the Supabase CLI here is v2.109.1 (v3.6.0 is available); update before the push is optional.

## 12. What I need from you

1. Copy the backup key into a password manager and a second copy of `C:\Users\shubi\PP-In-Backups\pp-prod-2026-12-15\` to another device. If you want a stronger guarantee, enable daily backups and point-in-time recovery in the Supabase dashboard.
2. Tell me when to run the push. I will repeat the migration list and the dry run first, and stop on any difference. I will not push without your explicit go-ahead at that moment.
3. After the push comes the code deploy (section 8, step 6), which is a separate approval.

## 13. Final migration preflight (2026-12-15, after the backup)

Read-only again. Nothing was applied, deployed, committed or pushed; `db push` ran only with `--dry-run`.

| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | Linked project is PP.In | **PASS** | `projects list`: **PP.IN**, ref `fcevkkmtxcdrjrefeuqn`, `linked: true`; `supabase/.temp/project-ref` holds the same ref [P] |
| 2 | `migration list --linked` | **PASS** | 56 applied on both sides, `0000` to `0055`; pending (local only): `0056, 0057, 0058, 0059`; remote-only: 0 [P] |
| 3 | `db push --linked --dry-run` | **PASS** | "Would push": `0056_rls_policy_performance.sql`, `0057_list_indexes_rank_triggers.sql`, `0058_rank_queue_review_pages.sql`, `0059_rank_min_interval.sql`, in that order, nothing else [P] |
| 4 | Exactly 0056 to 0059 pending, in order | **PASS** | Checks 2 and 3 agree |
| 5 | Encrypted backup and manifest still exist | **PASS** | `C:\Users\shubi\PP-In-Backups\pp-prod-2026-12-15\`: four `.enc` files and `MANIFEST.txt`, same sizes; each file's SHA-256 matches the manifest and each decrypts to its recorded plaintext hash (4 of 4); key file present (66 bytes) [V] |
| 6 | No production change since the previous pass | **PASS** | Section 13.1 |
| 7 | pg_cron 1.6.4 and prerequisites | **PASS** | Section 13.2 |
| 8 | Pre-check file (`0056_0058_prod_precheck.sql`) rerun | **BLOCKED** (not needed again) | The CLI lost access before this one query (section 13.3). Its content is covered by the queries in 13.1 and 13.2, which ran first; the full pre-check passed in the earlier pass |

### 13.1 Production unchanged since the previous pass [P]

| Item | Earlier | Now |
|---|---|---|
| Server version | 17.12 | 17.12 |
| Migration rows | 56, `0000` to `0055` | 56, `0000` to `0055` |
| Policies (public) | 60, fingerprint `07887dd3427d568ad211fdf26b39c14e` | 60, **same fingerprint** |
| Public tables / indexes / columns / functions / triggers | 26 / 92 / 253 / 42 / 46 | 26 / 92 / 253 / 42 / 46 |
| Row counts | photographers 24, packages 74, reviews 1, services 17, auth users 29, package ranking 74 | **identical** |
| Database size | 14 MB | 14 MB |
| Objects not owned by `postgres` | 0 | 0 |
| Long transactions / waiting locks / prepared transactions | 0 / 0 / 0 | 0 / 0 / 0 |
| 0056 to 0059 objects (queue, state, new functions, new indexes) | absent | absent; the old portfolio index is still present |

Counts, fingerprints and sizes equal the previous pass. This cannot prove that no single row changed; the row counts are the same, and the policy fingerprint and the object counts are the same as at backup time.

### 13.2 pg_cron and prerequisites [P]

- **pg_cron 1.6.4** (needs 1.5 or later for `30 seconds`). Existing job: `refresh-package-rank`, `30 18 * * *`, active. `process-package-rank` and `prune-cron-history` do not exist yet; 0058 creates them, 0059 reschedules the first.
- `postgres`: not a superuser, `bypassrls`, may use the `cron` schema and create objects in `app_private`.
- `refresh_package_rank()` is owned by `postgres`, `SECURITY DEFINER`, `search_path` pinned; only `service_role` can execute it and its trigger function.
- `app_private` exists (only `rate_limits`).

### 13.3 The CLI switched account during this pass

The first checks (project list, migration list, dry run and the production queries above) ran with the PP.In account. A little later `projects list` showed only `overseasnursing's Project` and database queries returned **403**. I ran no login or logout. The CLI keeps one login for the whole machine, so something else signed in with the other account (another terminal or a browser sign-in). I stopped after three attempts.

**Before the push:** confirm `npx supabase projects list` shows PP.IN again, then repeat checks 2 and 3 and the pre-check file once more. Do not sign in to any other Supabase account in any terminal in between.

### 13.4 What will be applied (fingerprint)

SHA-256 of the migration files the dry run lists, so the approved text cannot change unnoticed:

| File | SHA-256 |
|---|---|
| `0056_rls_policy_performance.sql` | `b983e451f694e831c97ea7f29f823b82021666b96a0514eff683e572b258b3ba` |
| `0057_list_indexes_rank_triggers.sql` | `0beaba0290d970b94a97c34f9c28db9841059eee7168b45c110cbe2f5cc21956` |
| `0058_rank_queue_review_pages.sql` | `da85a91712880e60c7fcfa30acb2f7f4e7d6666c27e686bf54af3b95359e5860` |
| `0059_rank_min_interval.sql` | `1bfab8c64e6f502daf93cd70baab7624efea17eaacce8643c2df459503ff7160` |

Git: branch `main`, last commit `91a7cbd`, 48 modified, 24 untracked, nothing staged, none of it committed (the migration files are untracked).

### 13.5 Exact sequence when you approve

1. `npx supabase projects list` shows PP.IN; `migration list --linked` and `db push --linked --dry-run` again: exactly 0056 to 0059.
2. Pre-check file: values as in sections 3 and 13.1. Take a new logical backup only if production changed.
3. `npx supabase db push --linked`. Each file is its own transaction; on any error stop and report.
4. Verify: `migration list` matches through 0059; `cron.job` holds `process-package-rank` at `30 seconds`, `prune-cron-history` and `refresh-package-rank`, all active; the queue empties within a minute; policy count 60; row counts unchanged (24 / 74 / 1 / 17 / 29).
5. The application code is a separate approval and deploy, straight after.

**I am stopping here. I will not apply anything until you say so.**

## 14. Push attempt (2026-12-15): STOPPED before applying anything

You approved applying 0056 to 0059. I ran the pre-push checks first, as instructed, and stopped at the first one that failed.

| Pre-push check | Result |
|---|---|
| 1. `projects list` shows PP.IN as the active account | **FAIL**: only `overseasnursing's Project` (ref `xdoiyowprgpbtyqfxqkb`, `linked: false`) is listed. The CLI is still signed in to the wrong account |
| 2. `migration list --linked` | **FAILED** (no access with this account) |
| 3. `db push --linked --dry-run` | **Not usable** (no access) |
| 4. Exactly 0056 to 0059 pending | **Not re-confirmed** (needs checks 2 and 3). Last confirmed earlier in this pass (section 13) |
| 5. SHA-256 of the four migration files | **PASS**: all four equal the values in section 13.4 and appear in this report |

**Result: `supabase db push` was NOT run. No migration was applied. Production was not changed.** No deploy, commit, push or setting change was made either.

**What is needed:** the CLI login switched to the other account again after the earlier correct login (see 13.3). Sign in as the PP.In owner and keep that session: `npx supabase logout`, `npx supabase login`, then `npx supabase projects list` must show **PP.IN**. Tell me when it does; I will repeat checks 1 to 5 and, if all match, apply the four migrations under your standing approval.

## 15. Re-check after you signed in to PP.In again (2026-12-15): ALL PASS, nothing applied

Read-only. `db push` ran only with `--dry-run`. Nothing applied, deployed, committed or pushed.

| Check | Result [P] |
|---|---|
| `projects list` | **PP.IN**, ref `fcevkkmtxcdrjrefeuqn`, `linked: true` (the file `supabase/.temp/project-ref` agrees): **PASS** |
| `migration list --linked` | 56 applied on both sides (`0000` to `0055`); pending: `0056, 0057, 0058, 0059`; remote-only 0: **PASS** |
| `db push --linked --dry-run` | Exactly `0056_rls_policy_performance.sql`, `0057_list_indexes_rank_triggers.sql`, `0058_rank_queue_review_pages.sql`, `0059_rank_min_interval.sql`, in that order: **PASS** |
| SHA-256 of the four files | All match section 13.4: **PASS** |
| Pre-check file (`0056_0058_prod_precheck.sql`) | Every row as expected: version 17.12, last migration `0055`, 60 policies with fingerprint `07887dd3427d568ad211fdf26b39c14e`, 0 objects not owned by `postgres`, rank function `search_path` only, old portfolio index present, 0 new index names, 5 category-limit rows (1 with a limit), read privileges true, 0 long transactions, pg_cron installed, 0 objects of 0058 present: **PASS** |
| pg_cron | 1.6.4; only the nightly job `refresh-package-rank` (`30 18 * * *`, active) exists: **PASS** |
| New objects (queue, state, new functions) | All absent, as expected: **PASS** |
| Production unchanged | 56 migration rows; 26 tables, 92 indexes, 253 columns, 42 functions, 46 triggers in `public`; rows photographers 24, packages 74, reviews 1, services 17, auth users 29, package ranking 74; 14 MB; no long transaction, waiting lock or prepared transaction: **PASS** |
| `postgres` role | not a superuser, bypasses RLS, can use `cron` and create in `app_private`; `refresh_package_rank()` owned by `postgres`, definer: **PASS** |
| Backup | Four encrypted files match the manifest; key file present: **PASS** |

**Everything is right.** The push is waiting for one final yes from you in this conversation.

## 16. Push attempt 2 (2026-12-15): STOPPED by the guard, nothing applied

You approved the push again. My command checks three guards first and pushes only if all pass: (1) `projects list` shows ref `fcevkkmtxcdrjrefeuqn` as linked, (2) the dry run lists exactly the four expected files, (3) the four file fingerprints match.

**Guard 1 failed:** `projects list` returned only `xdoiyowprgpbtyqfxqkb` (`overseasnursing's Project`), `linked: false`. The command aborted at that point, so the dry run and the push never ran. **No migration was applied and production was not changed.**

Findings about the cause [V]: no Supabase CLI process is running; the CLI login is a single entry in the Windows Credential Manager (`Supabase CLI:supabase`), shared by every terminal and project on this PC; no `SUPABASE_*` environment variable is set. Any `supabase login` for another project (for example the other projects open in VS Code) replaces it. The login was correct a few minutes earlier (section 15) and wrong again when the push started.

**To make the push possible:** (1) close or sign out of every other terminal and VS Code window that uses Supabase for another project; (2) `npx supabase logout`, `npx supabase login` as the PP.In owner; (3) confirm `npx supabase projects list` shows **PP.IN**; (4) tell me immediately, with no other Supabase command in between. The guards run in the same command as the push, so there is no gap.

## 17. Production push RESULT (2026-12-15, 08:20 to 08:21 UTC): APPLIED, all verified

You approved the push; the guarded command applied it only after PP.IN was the active project, the history showed 56 applied and exactly `0056,0057,0058,0059` pending, the dry run listed exactly the four files, and all four SHA-256 fingerprints matched section 13.4. `supabase db push --linked` printed "Applying migration" for 0056, 0057, 0058 and 0059 in order, with no migration error and exit code 0. The only warning is the known harmless CLI message about a missing `pgdelta-target-ca.crt` file (it concerns the CLI's local migration cache, not the database).

**Succeeded: 0056, 0057, 0058, 0059. Failed: none.** No code was deployed; nothing was committed or pushed; no Vercel or Cloudflare setting changed. No rollback was needed or attempted.

### Verification after the push [P]

| Check | Result |
|---|---|
| Migration history | **PASS**: 60 applied on both sides, `0000` to `0059`; pending 0; remote-only 0 |
| Cron jobs | **PASS**: `process-package-rank` `30 seconds`, active, command `SELECT public.process_package_rank_cron()`; `prune-cron-history` `15 19 * * *`, active; `refresh-package-rank` `30 18 * * *`, active, command `SELECT public.refresh_package_rank()` (unchanged) |
| Cron runs | **PASS**: `process-package-rank` succeeded 4 times in the first 70 seconds; **0 failed runs** |
| Queue and 30-second state | **PASS**: `app_private.rank_queue` and `rank_state` exist, **0 rows queued**, queue empty |
| New functions | **PASS**: `rank_due_in()`, `rank_worker_active()`, `process_package_rank()` (returns integer, `SECURITY DEFINER`, owner `postgres`, `search_path` pinned), `process_package_rank_cron()`, `queue_package_rank_trigger()`, `my_photographer_reviews_page(integer,integer)` |
| Function permissions | **PASS**: `process_package_rank` and `queue_package_rank_trigger` executable by `service_role` only; `my_photographer_reviews_page` by `authenticated` and `service_role`; nothing for `anon` |
| Triggers | **PASS**: `rank_on_packages`, `rank_on_photographers`, `rank_on_reviews` now queue; `rank_on_rules` still recalculates inside the write (admin rule changes immediate); 46 triggers in `public` as before |
| Policies | **PASS**: **60 policies still present**, none lost. Fingerprint `e323159ea41c0d6f1d4a8e61d48c3112`, **identical to the tested local database**; 36 now apply to `authenticated` only (intended change of 0056). All 26 public tables keep row-level security |
| Indexes | **PASS**: 95 (92, plus 4 new, minus 1 replaced): `packages_admin_list_idx`, `portfolio_images_updated_idx`, `portfolio_images_status_updated_id_idx`, `service_reviews_submitted_idx`; `portfolio_images_status_updated_idx` replaced as designed; rank function now has `work_mem=32MB` |
| Row counts | **PASS**: photographers **24**, packages **74**, reviews **1**, services **17**, auth users **29**, package ranking 74: all unchanged |
| Ownership | **PASS**: 0 objects not owned by `postgres` |
| Locks and transactions | **PASS**: 0 waiting locks, 0 long transactions |
| Live site (old code, public requests only) | **PASS**: `/`, `/search`, `/locations`, `/services` and the Vercel address answered **200**; no error page on `/search`. The old code works against the new database |

### What changed and what did not

- Changed: the schema objects above. No row of any table was changed by these migrations.
- The backup in section 6.2 remains the recovery point. Rollbacks (not used): `supabase/rollback/0059_rollback.sql`, `0058_rollback.sql`, `0056_0057_rollback.sql`.

### Still open

1. **Deploy the application code** (separate approval). The new code uses `my_photographer_reviews_page` and the queue; until it is deployed, ranking changes made by the live (old) code are picked up by the database job within about a minute.
2. After the deploy: the checks in section 8, step 7 (health, sign-ins, one price change and one review showing a new order within about a minute, one upload and one package copy against real R2).
3. Everything in sections 10 and 11 (Cloudflare, Vercel protection, monitoring, SMTP, real R2 test, daily backups and point-in-time recovery) remains open.
