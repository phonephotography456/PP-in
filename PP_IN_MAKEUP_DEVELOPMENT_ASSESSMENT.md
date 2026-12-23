# PhonePhotography.in: assessment of the previous Makeup Artist development

Date: 2026-12-23. Investigation and planning only. I did not modify code or database structures, run migrations, delete files or branches, stage, commit, merge, push or deploy. I ran one read-only type check (`tsc --noEmit`) in the Makeup worktree; it writes nothing. This report is a new, untracked file in the main repository.

**Labels**

- **[Verified]** checked in git, source or the local databases on 2026-12-23.
- **[Recorded]** from project notes or earlier reports, not re-verified.
- **[Judgement]** my assessment or estimate.

**Limits**

- I did not run the branch's tests, a build or any migration, so none of its behaviour is proven by me.
- I read the SQL structure, ownership code, route layout, tests and docs. I did not read every line of its ~8,400 lines.
- Production was not inspected (Supabase CLI is logged into another account).

---

## 1. What happened with the previous development

| Date (2026) | Event | Source |
|---|---|---|
| 12-21 | Branch `feat/mobile-makeup-artists` created from `main` at `75cd948` ("39") | reflog [Verified] |
| 12-21 14:14 | Commit `4d1ffad` phases 1 and 2: vendor schema, migrations 0064 to 0066, config, adapters | git [Verified] |
| 12-21 17:00 | Commit `f546c5c` phase 3: public Makeup pages, vertical-aware SEO, landing pages (0067) | git [Verified] |
| 12-21 18:02 | Commit `13fd1af` phase 4: vendor signup and panel | git [Verified] |
| after 12-21 | Phase 5 (admin screens, import, migration 0070) written but **never committed** | worktree status [Verified] |
| 12-22 | `main` moved on by five commits (to `f8aed39`), adding migrations 0070 to 0072 and other changes. The branch was not rebased | git [Verified] |

Then the work stopped. It was built under one set of assumptions: **photographers must not change at all, and one account equals one vendor type, fixed at signup.** Your final architecture contradicts both.

## 2. What actually exists

### 2.1 Where it lives

| Location | State | Risk |
|---|---|---|
| Branch `feat/mobile-makeup-artists` (3 commits) | Safe in the repository's `.git` | None |
| Worktree `c:/tmp/pp-mua` | 20 **uncommitted** paths: 10 modified files and 10 new paths (admin vendors, import, `0070_vendor_admin.sql`, tests, about 1,670 new lines plus 148 added and 23 removed in existing files) | **They exist only in `c:/tmp`**, outside the repository and outside OneDrive. Removing the worktree or cleaning the temp folder loses them |
| Other worktrees | `c:/tmp/pp-verify` (detached at the old merge base, one unrelated untracked test script); kilo `brick-puma` (clean, equals `main`) | Unrelated |
| Other branches | None contain Makeup work (`git branch -a --contains 13fd1af` lists only the feature branch). No stash. | None |
| Applied to a database | **Nowhere**: both local databases hold zero `vendor*` or `vertical*` tables or functions. Production never received them [Recorded] | Nothing to clean up in any database |

### 2.2 Name collision to be aware of

`main` already uses the word "makeup" for something else: photography **package extras** (`services.makeup_enabled`, `packages.makeup_included`, in about 18 files). These are unrelated to the Makeup Artist category. Keep the two apart in names, reviews and searches. The category key `makeup` is still free to rename because nothing is applied (for example to `makeup-artists`).

### 2.3 Size and composition (committed, against the merge base)

| Area | Files | Lines added |
|---|---|---|
| Migrations 0064 to 0069 | 6 | 1,087 (plus 116 uncommitted in 0070) |
| Rollback scripts | 6 | 108 |
| Drizzle schema | 6 | 230 |
| Library code (`verticals`, adapters, queries, SEO, panel data, JSON-LD) | 19 | 1,340 |
| Public components `Vendor*` | 10 | 693 |
| Vendor panel components `vendor-panel/*` | 8 | 678 |
| Public routes `mobile-makeup-artists/*` | 7 | 196 |
| API routes (uploads, contact lead, impression) | 6 | 243 |
| Tests and scripts | 10 | 1,286 (plus 361 uncommitted) |
| Docs (`VERTICALS.md`) | 1 | 59 |
| Edits to existing `main` files | 37 | 585 in 9 photographer panel files, 53 in 8 shared components, rest in lib, auth, proxy, sitemap |

Total: 106 files, 69 new and 37 modified, about 6,700 lines added. There are no TODO or FIXME markers.

### 2.4 What is complete, partial, not done

| Capability | State | Evidence |
|---|---|---|
| Vendor schema: categories, services, vendors, services offered, cities served, packages, portfolio, reviews, impressions, ranking | **Built, never applied** | 0064, 0065 |
| RLS, grants, guard triggers, rank queue, rollbacks | Built, never applied; the rollback for each migration exists | 0064 to 0069, `supabase/rollback` |
| Category config, attribute validation, SEO thresholds | Built | `src/lib/verticals.ts` |
| Typed adapter contract and both adapters | Built | `vertical-adapter.ts`, `photographer-adapter.ts`, `public-vendor.ts` |
| Public pages: hub, state, city, service, profile; sitemap; JSON-LD; landing pages | Built | `mobile-makeup-artists/*`, `Vendor*` components |
| Vendor signup (Google and password), 5-step setup, panel (dashboard, profile, services, packages, portfolio, reviews, areas, deactivate) | Built (committed) | phase 4 |
| Contact-click analytics and impressions for vendors | Built | `/api/vendor/*` |
| Admin: vendor list, approve, edit, packages, images, reviews, analytics, activity log, create and delete account, bulk import | **Built but uncommitted** | worktree |
| Type correctness | `tsc --noEmit` passes with exit code 0 over the committed and uncommitted tree [Verified, today] | |
| Test suites | Six suites exist (about 1,400 lines, roughly 180 checks). **Not run by me.** An earlier note says `test-seo` had 12 JSON-LD failures that also fail on `main` [Recorded] | |
| Sponsored placement for vendors | **Not built** | no `sponsored` in vendor SQL |
| Category selection after login, category switching, registry | **Not built** | |
| Shared dashboard shell | **Not built** (panel branches per page) | |
| Hair and Mehendi | **Not built**, and the code is not yet generic enough to add them cheaply (2.5) | |
| Production application, rebase, full review, launch content | **Not done** | |

### 2.5 Duplicates and conflicts

- **No second Makeup implementation exists.** There is one branch and one worktree.
- **Conflicts with `main`:** four files (`src/proxy.ts`, `src/lib/query-variant.ts`, `src/db/schema/index.ts`, `src/app/photographer/(panel)/profile/page.tsx`) and a migration number clash (two `0070` files; 0064 to 0069 sort before the 0070 to 0072 already on `main`).
- **Internal parallel stacks:** the vendor code mirrors the photographer code (upload route 139 versus 158 lines, plus panel, actions, queries, import, admin). This is by design, but it is duplicated behaviour.
- **Hard-coded to Makeup:** `VerticalKey = "photographer" | "makeup"`; 12 route files carry the literal `"makeup"` (7 public, 5 variant routes); `proxy.ts` has 15 references; also `edge-cache.ts`, `query-variant.ts`, `llms.txt`, `bulk-import.ts`, the admin menu label "Makeup Artists". Adding Hair today means copying about 12 route files and editing about 6 shared files.

## 3. Does it fit the approved architecture?

| Approved requirement | Fit | Evidence |
|---|---|---|
| One application, database, auth | **Yes** | |
| One vendor account per person | **Partly.** `vendors_user_id_unique` limits one vendor row, but nothing prevents the same person also holding a photographer row; only a token claim stops it | `0064` line 90; policies use `is_vendor_account()` |
| One active category at a time | **Wrong mechanism.** Enforced by an immutable `vertical` column and a claim | `0064` line 326; `verticalOf()` |
| Category selection after login | **No.** Chosen on the register form and stamped into the token by a trigger | `AuthForm.tsx`, `assign_vendor_vertical` (0066/0069), `claimVendorRole` |
| Admin-approved category switching | **No.** Impossible without rewriting rows that belong to the old category | immutable `vertical`; services and packages reference category services |
| Shared vendor dashboard framework | **No.** Nine photographer panel files branch per page; the vendor components themselves are reusable | `verticalOf` in `dashboard`, `layout`, `portfolio`, `profile`, `reviews`, `services` and more |
| Existing photographer infrastructure preserved | **Yes**, guarded by an allow-list test, but through 37 edited `main` files | `test-photographer-untouched.mjs` |
| Makeup, Hair, Mehendi as separate categories | **Partly.** Tables and config are generic; routes, proxy and the key union are hard-coded | 2.5 |
| Customer and professional under one account | **No.** Roles are single-valued; registration refuses a second role; the review policy requires the customer role | `register/route.ts`, `is_customer_account()` |
| Professional registry | **Not present** | |
| Phone number unique per person across categories | **Wrong.** Compares to every other row, so a switching vendor cannot reuse their own number | `0064` lines 273, 304 |

**Reading the table:** the data model and the category-agnostic code fit. The **identity layer** (who the vendor is, which category is active, how they sign up and switch) does not fit and has to be redone. That is about a fifth of the work, not all of it.

## 4. Options compared

| Criterion | A. Reuse and continue | **B. Partially reuse and refactor** | C. Clean up and start fresh |
|---|---|---|---|
| Existing work preserved | All | About 80 percent (all of schema shape, config, adapters, queries, components, admin, tests, docs) | Ideas only; code retyped |
| Meets approved architecture | **No**: cannot switch category, claim-based, signup choice | **Yes**, after the six changes below | Yes |
| Effort to reach the approved architecture (my hours) | Not reachable | **about 35 to 60** | **about 100 to 165** |
| Technical debt | High: claim authorisation and panel branching become permanent | Low if the review gate is honoured | Lowest in theory; real risk of repeating the same design |
| Database and migration risk | Same migrations; no data to protect | **Lowest**: nothing is applied anywhere, so migrations can be **edited in place before first apply**; no corrective migrations | Same; need new migrations |
| Security | Claim-based checks remain | Replaced by database ownership; reviewed once | Same as B, plus fresh bugs |
| Hair and Mehendi | Copy about 12 route files and edit shared files per category | Generalised once, then config only | Generalised once |
| Impact on photographers | 37 edited files, guarded | Panel files change in a controlled refactor; tests before and after | Equivalent |

### Recommendation: **Option B, partially reuse and refactor.**

Reasons:

1. **The expensive parts are correct in kind and never shipped.** Schema, RLS, guards, ranking, SEO thresholds, adapters, validators, public and panel components, admin screens, import and tests are written against a category parameter. A fresh build would recreate these almost line for line.
2. **Nothing is applied anywhere**, so changing the identity parts costs only edits to unapplied files. There is no production data to migrate, no rollback to rehearse for the schema change itself.
3. **Option A is ruled out** by the approved switching requirement.
4. **Option C** costs roughly 65 to 105 extra hours to reach the same place and carries the risk of re-making the same mistakes without the existing test and doc base.

**Conditions (this is a decision gate, not a blanket approval):**

- A full code and security review happens **before** anything is ported (phase 2). If it finds that a specific piece, for example the RLS and guard SQL in 0064, is not sound, rewrite that piece only. That is still Option B.
- Do not merge the branch as it stands. Port it into a new integration branch from `main` after `main` is released.
- The uncommitted work is first preserved by you (section 6.1).

## 5. What to preserve, adapt and retire

### 5.1 Preserve (keep, with only the adaptations listed)

| Item | Adaptation |
|---|---|
| `verticals`, `vertical_services` | Add a lifecycle or display fields if needed |
| `vendors`, `vendor_services`, `vendor_service_areas`, `vendor_packages`, `vendor_portfolio_images`, `vendor_reviews`, `vendor_impressions`, `vendor_contact_leads`, `vendor_package_rank` and their RLS, grants and guards | Uniqueness (section 5.2), phone rule, ownership by active profile |
| `vendor_admin_log` and `0070` functions (`admin_create_vendor`, `admin_delete_vendor`) | Generalise to a platform audit log; remove claim stamping in `admin_create_vendor` |
| `src/lib/verticals.ts` config, `validateAttributes`, `attributeFacts`, `comboRuleFor` | Widen the key type; later move definitions to data |
| `vertical-adapter.ts`, `photographer-adapter.ts`, `public-vendor.ts`, `vendor-queries.ts`, SEO and JSON-LD helpers | None to minor |
| Public components `Vendor*` | None |
| Panel components `vendor-panel/*` | Become the generic vendor module behind the shared shell |
| Vendor admin screens, import, landing-page vendor filters | Parameterise the menu label by category |
| Rollback scripts, six test suites, `docs/VERTICALS.md` | Update for the new identity model |
| Public route pattern `mobile-makeup-artists/*` | Keep for Makeup; generate the same shape for other categories |

### 5.2 Retire (do not port; replace)

| Retire | Replaced by |
|---|---|
| `vendors_user_id_unique` (one vendor row per person) and the "owner cannot change vertical" rule as the switching mechanism | Registry `professional_profiles` with lifecycle; one profile per account per category; one active |
| Category chosen on the register form (`AuthForm` radio, `vertical` in signup metadata) | Category-less registration; selection after login |
| `assign_vendor_vertical` trigger (0066, fixed in 0069), `claimVendorRole`, the callback's `vendorType` handling | Database function that creates the profile on category selection |
| `app_metadata.vertical` as **authorisation** (`is_vendor_account(vertical)`, `verticalOf()` in guards) | `owns_active_profile()` in the database; the claim stays only as a routing hint |
| Per-page `if (verticalOf(...) !== "photographer")` branches in nine photographer panel files | Shared shell plus section registry |
| `ensureVendorProfile` creating a profile lazily from the claim | Explicit creation at category selection |
| Phone guards comparing to every other row | Compare by account |
| `test-photographer-untouched.mjs` allow-list approach | Before and after behaviour snapshot tests for photographer pages and panel |
| Hard-coded `"makeup"` in routes, proxy, edge cache, query variants, `llms.txt`, admin menu | Derived from the category config |
| Migration numbers 0064 to 0070 | Renumbered to 0073 and up (edited in place before first apply) |

### 5.3 Code cleanup versus database and data cleanup

| | Code cleanup | Database and data cleanup |
|---|---|---|
| What | The retire list above, done by **not porting** those pieces into the new integration branch | **None required.** No database holds any vendor object or data. Nothing to drop, no data to preserve |
| Destructive step | None. The old branch stays untouched as an archive | None |
| Dependencies | Registry migration must exist before the identity code; shared shell before per-page branches are removed | Only future: migrations 0064 to 0070 are a dependency chain (0065 needs 0064; 0067 needs 0066; 0068 to 0070 need 0064), apply and roll back in that order |
| Safety check | Photographer snapshot tests before and after | Before the first apply anywhere, confirm again that no `vendor*` or `vertical*` objects exist in the target |

### 5.4 Safe retirement sequence (you control all Git and deployment actions)

1. **Preserve the uncommitted work.** Commit it on the branch (a work-in-progress commit) or copy `c:/tmp/pp-mua` somewhere durable. Do this first; it is the only unprotected asset.
2. Keep the branch `feat/mobile-makeup-artists` as the archive. Consider a tag on `13fd1af` and a push of the branch to a remote backup.
3. Release `main` and verify production (phase 1).
4. Create a new integration branch from the released `main`. Do not rebase or merge the old branch.
5. Port in this order: schema and migrations (renumbered, identity parts rewritten), config and adapters and queries, public pages, panel components behind the new shell, admin, tests.
6. After the new branch is merged and verified, decide separately whether to retire the old branch and the `c:/tmp` worktree. Nothing is deleted before then.

## 6. Final marketplace roadmap and effort

My own active hours, reuse already counted. Excludes your review, approvals, access, content, supply recruitment and waiting.

| # | Phase | What | Reuse from the Makeup work | Hours |
|---|---|---|---|---|
| 1 | Audit and production verification | Fix CLI account, verify production, backup and restore, release `main` (0062, 0063, 0070 to 0072) | None | 4 to 8 |
| 2 | Preservation and cleanup of the abandoned work | Preserve WIP, new integration branch from released `main`, renumber, resolve four conflicts, **full code and security review**, record findings | Entire branch is the input | 10 to 18 |
| 3 | Shared identity and professional registry | `professional_profiles`, switch requests, active-profile function, phone rule per account, relaxed customer role, self-review block, backfill with existing ids | Rewrite identity parts of 0064; keep the rest | 12 to 20 |
| 4 | Registration, category selection, switching | One login, category-less signup, selection page, switch request and admin approval, archive and reactivate | New; reuses admin log | 10 to 16 |
| 5 | Shared vendor dashboard | Shell, section registry, generic vendor module, remove per-page branching | `vendor-panel/*` components reused as is | 8 to 14 |
| 6 | Makeup integration | Generalise routes, proxy, cache, variants from config; admin parity (sponsored placement, menu); tests; pilot content and QA | Most of the branch | 10 to 18 |
| 7 | Hair | Category rows and config, services, content, QA | Generic code from phase 6 | 4 to 8 |
| 8 | Mehendi | Same; then decide on database-defined categories | Same | 3 to 6 |
| 9 | Cross-category discovery and SEO | Search read model if needed, per-category sitemap index, brand copy, JSON-LD | Adapters, SEO helpers | 10 to 18 |
| 10 | Monetisation and scaling | Sponsored placement parity, analytics rollups, load tests, caching review | Ranking engine, impressions | 10 to 20 |
| | Hardening across phases | Tests, load run, security review | | 15 to 25 |

**Total: about 96 to 171 hours** (phases 1 to 8 about 61 to 108). Confidence is low for phases 1 and 6 (production unseen; supply side).

**What the Makeup work saves:** building the same scope from nothing is about 100 to 165 hours for the vendor stack alone (rough split: schema and SQL 25 to 40, library and adapters 20 to 30, public pages 12 to 20, panel 15 to 25, admin and import 15 to 24, tests 15 to 25). Option B reaches the approved architecture for about 35 to 60 hours of changes on top, so the saving is about 65 to 105 hours, provided the phase 2 review gate passes.

Photographer safety throughout: snapshot tests of public metadata and panel behaviour before and after each phase; no photographer table, id or URL changes.

## 7. Immediate next steps

1. **Today:** protect the uncommitted work in `c:/tmp/pp-mua` (you commit it on the branch or copy it). Nothing else in this plan is as time-sensitive.
2. **Decide Option B** and the open questions from the reassessment: Makeup, Hair and Mehendi separate or one "Beauty" category, switch cooldown, archived-profile redirect, new-category verification level, hosting, brand copy.
3. **Restore Supabase access to PP.IN** (`supabase login` with the right account), then start phase 1: verify production, confirm backup and restore, release `main`.
4. After release, start phase 2: new integration branch, full review of the preserved work, written findings.
5. Do not start phases 3 and later until the review is done, because it may change their effort.

## 8. Honest caveats

- A passing type check is not proof of correct behaviour. The six suites must be run on the new branch before and after each phase.
- The branch's claim that photographers are untouched is true in behaviour intent, not in files: 37 shared files were edited, nine in the photographer panel.
- The `vendor_*` design is sound for categories that sell packages. It is not a fit for studios with hourly slots or other different workflows; those will need their own tables later.
- The effort figures are my estimates from the size and shape of the code, not measurements.
