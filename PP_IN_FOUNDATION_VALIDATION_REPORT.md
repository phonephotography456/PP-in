# PhonePhotography.in: independent validation of the marketplace plan

Date: 2026-12-23. Validation and planning only. I changed no code, database, migration or configuration. I did not commit, push, merge, delete branches or worktrees, or deploy. The uncommitted work in `c:/tmp/pp-mua` is untouched. The only files I have created in your repository are my reports (untracked).

**Labels:** [Verified] checked in git, source or the local databases; [Recorded] from project notes, not re-checked; [Judgement] my assessment or estimate.

**Limits:** production not inspected (Supabase CLI is on another account); I did not run the branch's tests, a build or migrations; I read the structure, SQL policies and grants, ownership code, tests and docs of the branch, not every line.

---

## 1. Verdict

# APPROVE WITH CHANGES

The plan is sound. The Makeup work is a **strong foundation for the data model, the public site, the admin and the vendor dashboard components**. It is **not** a foundation for the identity layer, which must be redone as you already intend. Five conditions are attached (section 2).

**One correction to my own earlier number.** I earlier said the adaptation would take about 35 to 60 hours. That figure is **not realistic as a total**. It covered only the narrow edits to existing code. A bottom-up count that includes the review, the registry, category selection and switching, the shared shell, parity with new `main` features and the tests gives **about 75 to 125 hours** to get Makeup running on the shared architecture, and about **110 to 195 hours** for the whole roadmap including Hair, Mehendi, discovery and monetisation (section 7). The reuse decision still holds, because starting fresh would cost roughly 70 to 110 hours more.

---

## 2. The five conditions of approval

1. **Preserve first.** The 20 uncommitted paths exist only in `c:/tmp/pp-mua`. You commit or copy them before anything else. Nothing in this plan touches them.
2. **Never merge the old branch.** Port it into a new integration branch cut from `main` after `main` is released. Review it in full before porting (about 8 to 14 hours).
3. **Registry maintained by database triggers**, not by changing every place that inserts a profile (section 5). It needs a lifecycle (active or archived) and "at most one active profile per account".
4. **Make four explicit product decisions that reverse current behaviour**: customers who have reviewed may become professionals (today blocked); a professional may review others; the phone number is unique per person, not per profile; category is chosen after login (section 4).
5. **Replace the "photographer files untouched" allow-list test** with before and after behaviour snapshots, because the shared-shell refactor deliberately edits those files.

---

## 3. Answers to your questions

### 3.1 Can the Makeup development genuinely be reused as the foundation?

**Yes for about three quarters of it** [Judgement]. The branch is about 8,500 lines in total (6,700 committed, about 1,800 uncommitted). It is written around a category parameter, not around "makeup". What I checked:

- Schema, RLS, grants and guards mirror the photographer rules table for table (26 policies in `0064`, column-level `anon` grants that hide `user_id`, `email` and reviewer ids, every function revoked from `PUBLIC` and re-granted narrowly) [Verified].
- It type-checks cleanly: `tsc --noEmit` exit code 0 over the committed and uncommitted tree [Verified].
- It has six test suites (about 1,800 lines with the uncommitted admin one), per-migration rollbacks, an "add a vertical" guide and no TODO markers [Verified].
- **Nothing is applied in any database**, so the SQL can still be edited in place before its first run [Verified: zero `vendor*` or `vertical*` objects in both local databases; production never received them, Recorded].

I did **not** verify runtime behaviour. That needs the test run in section 6.

### 3.2 What is reused directly, refactored or rebuilt

| Reuse directly | Refactor | Rebuild (new code that does not exist) |
|---|---|---|
| Child tables and their RLS, grants and guards: `vendor_services`, `vendor_service_areas`, `vendor_packages`, `vendor_portfolio_images`, `vendor_reviews`, `vendor_impressions`, contact leads | `vendors` table: uniqueness, owner policies, guards | `professional_profiles` registry, lifecycle, consistency checks |
| `verticals`, `vertical_services` | `is_vendor_account()` (6 references in the SQL): becomes "owns the active profile" | Category selection page and the function that creates a profile |
| Ranking tables, queue, 30 second job (0065) | Phone guards (both tables) | Switch request table, vendor request screen, admin approval queue, approval function |
| Config, attribute validator, SEO threshold rules (`verticals.ts`) | `verticals.ts` type: `"photographer" \| "makeup"` becomes open | Shared dashboard shell and section registry |
| Adapter contract, both adapters, queries, JSON-LD, metadata helpers | `vendor.ts`, `vendor-profile.ts`, `vendor-actions.ts` ownership calls (12 uses of `verticalOf`, 11 of `requireVendor` or `asVendor`) | Unified login, category-less registration |
| Public components `Vendor*` (10 files, 693 lines) | Nine photographer panel files that branch per page | Snapshot tests for photographer pages and panel |
| Dashboard components `vendor-panel/*` (8 files, 678 lines) | `AuthForm`, register, verify, Google, callback routes | Platform audit log extension |
| Admin: vendor list, approve, edit, packages, images, reviews, analytics, activity log, create and delete, import (uncommitted) | `proxy.ts` (15 hard-coded Makeup references), `edge-cache.ts`, `query-variant.ts`, `llms.txt`, admin menu label | Vendor parity with `main`'s new features (section 5, item 8) |
| Upload and lead and impression routes, import code | Twelve route files with the literal `"makeup"` (kept thin; generated from config) | |
| Rollbacks, suites (adjusted), docs | Migration numbers 0064 to 0070 to 0073 and up | |

### 3.3 Is the shared identity registry and dashboard architecture technically sound?

**Yes, with the refinements below.**

- **Registry:** one row per account per category, `lifecycle` active or archived, a partial unique index allowing one active row per account, reusing existing photographer and vendor ids. Dropping that one index later allows several simultaneous categories. This is the simplest design that supports switching with preserved history.
- **Dashboard:** shared shell, a registry mapping section to component, category modules for specifics. The vendor components already exist and are generic enough to be the default module. The photographer components stay as they are and are only re-routed to.

### 3.4 Hidden database, authentication, authorisation, RLS, migration or integrity problems

Found in this validation (new items marked **new**):

| # | Problem | Evidence | Severity | Fix |
|---|---|---|---|---|
| 1 | Switching is impossible in the branch's model | `vendors_user_id_unique`; vertical immutable | Critical | Registry (section 5) |
| 2 | Authorisation depends on a token claim; no database rule stops one account holding a photographer and a vendor row | `is_vendor_account()`, `verticalOf()` | High | Database truth via registry; claim is only a hint |
| 3 | **New.** `main` deliberately blocks upgrading an account that has written reviews to a photographer | `src/app/auth/callback/route.ts` line 43 uses `hasCustomerActivity` | High (product conflict) | Reverse deliberately; keep the existing upgrade method (below) |
| 4 | **New.** The existing role upgrade writes `auth.users` through the app's database connection, then refreshes the session | `claimPhotographerRole`, callback line 47 | Medium | **Reuse** it; no new definer function needed. It depends on the production app role being allowed to update `auth.users`; `main` already depends on that |
| 5 | **New.** Many places insert photographers directly: ten test scripts, `seed-dev.mjs`, the admin function `admin_create_photographer`, the app and the importer | `git grep` on `main` | High if the registry were mandatory | Maintain the registry with a trigger so no insert path changes |
| 6 | **New.** Account deletion removes one profile and the auth user; it refuses any account whose role is not photographer. With several profiles over time it must remove registry rows and all profiles | `admin_delete_photographer`; `admin_delete_vendor` (0070) duplicates it | Medium | One delete function for the account |
| 7 | The phone guards compare against every other row, so a person cannot reuse their own number after switching | `0064` lines 273 and 304 | Medium | Compare by account |
| 8 | **New (resolved).** An archived profile must not be editable by its owner. Existing mechanism: `photographer_content_locked` and `vendor_content_locked` lock child tables when `status` is `rejected` or `inactive` | functions read from the database | Low | Archive = `status inactive` reuses the lock; test it |
| 9 | App database role bypasses RLS (local `supabase_admin`) | `.env.local` | High before money, medium now | Review production role |
| 10 | **New.** `main` gained features since the branch started that vendors lack: localities (`areas`, 24,837 rows), photographer slug redirects (0070), city rename redirects (0072). The Makeup URLs would not follow a renamed city | `git diff 75cd948 main`; proxy has no Makeup redirect | Medium (SEO) | City-rename redirect for category URLs is required; localities and vendor slug redirects can wait |
| 11 | Vendor public policies read `photographer_category_limits`, a photographer table | `0064` policies | Low | Acceptable; document the dependency |
| 12 | Test suites depend on migration numbers and on the claim | 17 scripts touch `raw_app_meta_data`, five are vendor-specific | Medium | Update the five vendor suites |
| 13 | Migration clash and four conflicting files | `git merge-tree` | Critical, mechanical | Renumber and port |

I found **no problem that makes the SQL unsound**. The grant and policy work is careful. The problems are about identity and about parity with `main`, not about the tables.

### 3.5 Will it support more categories without rebuilding?

**Yes, for categories that sell packages** (Makeup, Hair, Mehendi, editors, stylists, assistants). After the generalisation step (section 7, item 9), a new category is: database rows, a config entry and about a dozen thin route files that call shared views. I count about 2 to 3 hours of work per category, plus content. A category with a different workflow (studios with hourly slots) will need its own tables.

### 3.6 Is there a better or simpler architecture?

The architecture is right. Four **simplifications** make it cheaper and safer:

1. **Registry maintained by triggers** on `photographers` and `vendors`, with no foreign key from those tables to the registry. No insert path, seed or test changes. A nightly check reports any mismatch.
2. **Reuse the existing role upgrade** (`claimPhotographerRole` plus session refresh) instead of writing a new database function.
3. **Keep the `/photographer/...` panel URLs** for all vendors for now. Renaming them to `/vendor` adds redirects and edge-cache rules for no functional gain.
4. **Keep thin per-category route folders**, generated from config, instead of one dynamic catch-all, which would collide with `/[slug]` landing pages.

There is no simpler architecture that satisfies one platform, one identity, history-preserving switching and preserved photographer ids. The alternatives I tested and rejected: rewriting the category column in place (corrupts history), a claim-only model (no database guarantee), a universal vendor table (forces photographer migration), separate systems (duplicates everything).

### 3.7 Is 35 to 60 hours realistic?

**No, as a total. Yes for a narrow slice.** See section 7 for the bottom-up count. In short:

| Scope | Hours |
|---|---|
| Narrow: rewrite identity-dependent code (SQL and about 25 code references) and refactor the panel pages | about 25 to 45 (this is what the 35 to 60 figure meant) |
| **Makeup running on the shared architecture, reviewed and tested** | **75 to 125** |
| Whole roadmap through Hair, Mehendi, discovery and monetisation | 110 to 195, plus about 15 percent contingency for review findings |

---

## 4. Four decisions that reverse current behaviour

These conflict with deliberate rules on `main`, so they must be approved, not discovered during coding:

1. **A customer who has written reviews may become a professional** (today the Google upgrade path refuses them).
2. **A professional may review other professionals** (today only the customer role may). Add a rule that nobody reviews their own profile.
3. **Phone numbers are unique per person**, not per profile (needed for switching and for the same person in two categories later).
4. **Category is chosen after login**, not at registration.

---

## 5. Confirmed design with the simplifications

```mermaid
flowchart TB
  AUTH[auth.users: one account] --> REG[professional_profiles: id, account, category, lifecycle]
  REG --> PH[photographers + photographer tables - unchanged]
  REG --> VEN[vendors + vendor_* tables - shared by all other categories]
  VEN --> CAT[verticals + vertical_services + config]
  SW[category_switch_requests] --> REG
  PH --> PUB[Public pages per category: own URL tree, own index rules]
  VEN --> PUB
  REG --> DASH[One dashboard shell + section registry]
  DASH --> M1[Photographer sections - existing components]
  DASH --> M2[Generic vendor sections - existing vendor-panel components]
```

Rules:

1. `professional_profiles(id = photographers.id or vendors.id, account_id, vertical, lifecycle, activated_at, archived_at)`, unique on `(account_id, vertical)` and a partial unique index on `(account_id)` where `lifecycle = 'active'`. Populated by triggers and a backfill. No ids change.
2. Switching: request, admin approval, then one transaction that archives the old profile (set `status = 'inactive'`, which engages the existing content locks), creates or reactivates the new one as pending, and writes an audit entry. Old rows, reviews, portfolio and R2 files are never touched.
3. The active category is read from the registry in the database. The token claim remains only a routing hint, refreshed after a switch.
4. Archived profile URLs redirect to the relevant listing (decision needed, section 9).
5. Everything stays additive for `main`. Photographer tables, ids and URLs do not change.

Parity with `main` that I recommend **including**: category URLs follow city renames. **Deferring**: localities for vendors, vendor slug redirects (a decision for later).

---

## 6. What must be proven before porting

1. Run the branch's own suites on an isolated copy (not your database) and record results.
2. Full review of the SQL guards (`0064`) and the upload, lead and impression routes, and the vendor ownership code.
3. Compare `main`'s photographer pages before and after the port for sample URLs: HTML metadata, canonical, JSON-LD, sitemap entries.

Any failure that is not mechanical is recorded and sized before phase 3 starts.

---

## 7. Realistic effort (my active hours, bottom-up)

Excludes your review, access, content, supply recruitment, legal and waiting.

| # | Task | Hours | Basis |
|---|---|---|---|
| 1 | Production verification and release of `main` | 4 to 8 | access, backup, 0062, 0063, 0070 to 0072 |
| 2 | Preserve, new integration branch, renumber 0064 to 0070, four conflicted files, city-rename redirects for category URLs | 5 to 9 | merge-tree result; 37 edited shared files |
| 3 | Full review of the branch (SQL, actions, routes) plus running its suites | 8 to 14 | about 8,500 lines |
| 4 | Registry: triggers, backfill, RLS, consistency check, one account-delete function | 8 to 12 | 30 tables; many insert paths |
| 5 | Identity rework: active-profile function replacing `is_vendor_account` (6 SQL uses), phone guards, role relax, self-review rule, reversal of the customer-activity rule | 8 to 14 | about 25 code references |
| 6 | Registration, unified login, category selection page and profile creation | 8 to 12 | `AuthForm`, register, verify, Google, callback, `vendor-profile` |
| 7 | Switching: request, admin queue and approval, archive and reactivate, archived-page redirect, cooldown, audit | 10 to 16 | new |
| 8 | Dashboard shell and section registry; remove branching in nine panel files | 6 to 12 | components exist |
| 9 | Generalise routes, proxy, cache, variants and admin menu from config; sponsored placement parity | 8 to 15 | 15 proxy references, 12 route files |
| 10 | Tests: update five vendor suites, new registry, switch and RLS suites, photographer snapshot tests, full run and fixes | 12 to 20 | |
| | **Subtotal: Makeup on the shared architecture (items 2 to 10)** | **73 to 124** | |
| | With production release (item 1) | 77 to 132 | |
| 11 | Makeup launch: content, pilot cities, QA, load test | 6 to 12 | |
| 12 | Hair | 4 to 8 | config and content |
| 13 | Mehendi | 3 to 6 | config and content |
| 14 | Cross-category discovery, per-category sitemap index, brand copy, JSON-LD | 10 to 18 | |
| 15 | Monetisation and scaling (sponsored parity, rollups, load tests) | 10 to 20 | |
| | **Total** | **110 to 196** | |

Add about 15 percent contingency until item 3 is finished. Confidence is low for items 1 and 11 (production and supply unknown) and medium elsewhere.

**Why reuse is still right:** the same scope built from scratch is about 150 to 240 hours (a new vendor stack of 100 to 165 plus the same new identity, switching, shell and test work), so reuse saves roughly **70 to 110 hours**, provided the review in item 3 does not find the SQL unsound (it looks sound).

---

## 8. Implementation roadmap (in order)

| # | Step | Depends on | Main risks | Done when |
|---|---|---|---|---|
| 0 | **Preserve** the uncommitted work (you) | none | Loss of `c:/tmp/pp-mua` | Committed on the branch or copied to a durable place |
| 1 | Verify production and release `main` | PP.IN CLI access, backup and restore proof, hosting | Unknown production state; wrong project | `projects list` shows PP.IN; restore tested; migrations match; health green |
| 2 | Integration branch from released `main`; renumber; resolve conflicts; city-rename redirects | 0, 1 | Merge mistakes | Builds; type check and lint clean; photographer snapshot baseline taken |
| 3 | Full review of the preserved work; run its suites on an isolated copy | 2 | Defects in SQL or routes | Written findings, all critical items fixed, suites green |
| 4 | Registry with triggers, backfill, consistency check, unified account delete | 3 | Photographer regression; drift | Counts equal photographers plus vendors; row fingerprints unchanged; RLS tests pass |
| 5 | Identity rework (SQL and code), the four reversals in section 4 | 4 | Stale sessions; policy gaps | Cross-profile authorisation tests; old sessions still work |
| 6 | Registration, unified login, category selection | 5 | Role upgrade and session refresh | New account can become a professional in any category; Google and password both work |
| 7 | Dashboard shell and section registry | 5 | Breaking the live photographer panel | Photographer panel snapshot identical; vendor panel renders from the registry |
| 8 | Switching (admin-only function first, vendor request screen and queue next) | 6, 7 | Data loss; abuse | Rehearsal on a copy: old profile, reviews, portfolio and files unchanged; new profile pending; cooldown enforced |
| 9 | Generalise routes, proxy, cache, menu; sponsored placement parity | 7 | Drift between stacks | A new category needs config plus thin route files only |
| 10 | Makeup launch in pilot cities | 3 to 9 | Thin pages, moderation backlog | Index threshold met; load target met |
| 11 | Hair, then Mehendi | 9, 10 | Overlap with Makeup | Config only, no new tables; decide database-defined categories |
| 12 | Cross-category discovery and SEO, then monetisation | 11 | SEO regression | Photographer metadata unchanged by test; sitemap index valid |
| 13 | Transactions (bookings, payments) when commercially justified | decision D1 earlier | Compliance | Out of scope |

**Order notes:** switching can launch in two stages (admin-only first, vendor request screen second) so Makeup does not wait for the full workflow. Items 6 and 7 can run in parallel after item 5.

---

## 9. Decisions still needed from you

1. Approve the four reversals in section 4.
2. Makeup, Hair, Mehendi as separate categories is confirmed. Note that many bridal artists offer all three; one active category means they must choose. The registry allows two active later by removing one index. Do you want that planned for version two?
3. What happens to an archived (switched) profile's public page: 404, 410 or redirect to the listing? I recommend redirect.
4. Switch rules: cooldown (suggested 90 days) and verification level for the new category.
5. Vendor parity with `main`: include localities and slug redirects now, or later (I recommend later).
6. Hosting provider and who restores the Supabase CLI login to the PP.IN account.
7. Brand copy for non-photography categories before Makeup goes public.

---

## 10. What to do next

1. **Today:** protect the uncommitted work in `c:/tmp/pp-mua` (you).
2. Approve the verdict, the conditions in section 2 and the decisions in section 9.
3. Restore PP.IN Supabase access and run steps 1 to 3 only. Re-estimate steps 4 onward from the review findings.
4. Do not start identity or panel changes before the review, and do not merge the old branch.

## 11. Honest caveats

- Reuse of the SQL depends on the review and the test run; I have only read it.
- A passing type check proves types, not behaviour.
- The estimates are mine, from code size and shape, not from measurement. The 35 to 60 hour figure I gave earlier was too low as a total and is withdrawn.
- Production may differ from the project notes; items 1 and 11 may move.
