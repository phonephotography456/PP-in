# PhonePhotography.in: final implementation roadmap

Date: 2026-12-23. Plan only. I changed no code, database, migration or configuration. I did not commit, push, merge, delete the old Makeup branch or worktree, or touch the uncommitted work in `c:/tmp/pp-mua`. Implementation has not started. This plan is for your review and approval.

**Labels:** [Verified] checked in code or the local databases; [Proposal] my design or estimate; [Confirm] a small interpretation I need you to confirm.

**Limits:** production not inspected (the Supabase CLI is on another account). I did not run the old branch's tests. File lists below come from reading the repository and the branch; the Phase 1 review may add items.

---

## 1. Approved decisions and how each is built

| # | Your decision | How it is implemented |
|---|---|---|
| 1 | Customers who have written reviews can become professionals | Remove the `hasCustomerActivity` block in `src/app/auth/callback/route.ts`; add an in-app "Become a professional" action using the existing `claimPhotographerRole` plus session refresh |
| 2 | Professionals can review professionals; no self-review | Review policies accept role `customer` or `photographer`, and refuse when the reviewed profile belongs to the same account. Enforced in the database and in the UI |
| 3 | Phone numbers unique per person | Both phone guards compare `user_id` (the account), not the row. For photographers this is identical to today because each user has one photographer row |
| 4 | Category chosen after login | Registration collects name, phone and password only. A new page after login creates the profile in the chosen category. Auto-creation of a photographer row at signup is removed |
| 5 | One active category now; multiple in V2 | Registry with a partial unique index "one active profile per account". V2 drops that index |
| 6 | Old public profile returns 410 Gone after a switch | A public-safe function `profile_is_gone(category, slug)`; the proxy answers 410 with a noindex page. History is preserved |
| 7 | 90 day cooldown with admin override | Enforced in the approval function; an admin may override with a mandatory reason that is audit-logged |
| 8 | New profile needs standard verification | Every switch creates the new profile as `pending`; the existing approval checklist and admin approval apply |
| 9 | Defer vendor localities and slug redirects | Not built. Listed in section 9 |
| 10 | City-rename redirects for category URLs | Added to the proxy for every category base path (Phase 7) |
| 11 | Photographer functionality, IDs, URLs, SEO intact | No photographer table, id or URL changes. Guarded by snapshot tests (section 5) |

### Interpretations I need you to confirm

| ID | Interpretation | Why I chose it |
|---|---|---|
| C1 | The 90 days run from the activation of the current active profile. A profile that was never approved (still pending or rejected) can be changed without waiting | Someone who picked the wrong category by mistake before approval should not wait 90 days. Admin override covers any other case |
| C2 | Switching back to an earlier category also returns that profile to `pending` for approval | Consistent with decision 8, and simpler than a second rule |
| C3 | 410 applies only to profiles archived by a switch. Admin deactivation and self-deactivation keep returning 404 as today | Preserves existing behaviour. 410 is reserved for a deliberate, permanent category change |
| C4 | The old profile stays visible to admins only (no vendor-facing history page in V1) | Keeps V1 small; data is preserved either way |
| C5 | No `vertical` claim in the login token. The active category is read from the database on each panel request (one indexed query, cached per request) | Removes the stale-token risk and 12 `verticalOf` uses |

---

## 2. Sequence and dependencies

```mermaid
flowchart LR
  P0[0 Preserve, verify production, release main] --> P1[1 Integration branch and port skeleton]
  P1 --> P1B[1B Full review and baseline test run]
  P1B --> P2[2 Registry and identity in the database]
  P2 --> P3[3 App identity layer]
  P3 --> P4[4 Category selection]
  P3 --> P5[5 Shared dashboard shell]
  P4 --> P6[6 Switching, cooldown, 410 Gone]
  P5 --> P6
  P5 --> P7[7 Generalise routes, SEO, city redirects, parity]
  P6 --> P8[8 Account deletion and admin parameterisation]
  P7 --> P8
  P8 --> R2[Release 2: foundation, Makeup inactive]
  R2 --> P10[10 Makeup launch]
  P10 --> P11[11 Hair]
  P11 --> P12[12 Mehendi]
  P12 --> P13[13 Discovery, SEO, monetisation]
```

Critical path: 0, 1, 1B, 2, 3, 4 or 5, 6, 8, Release 2, 10. Phases 4 and 5 can run in parallel after phase 3; phase 7 can start after phase 5.

---

## 3. Release plan

| Release | Contents | Gate |
|---|---|---|
| **R1** | `main` as it is today (migrations 0062, 0063, 0070 to 0072 plus current code) | Phase 0 acceptance |
| **R2** | All of phases 1 to 8: registry, identity, selection, shell, switching, generalisation, vendor tables. **Makeup, Hair and Mehendi inactive** (only the photographer category is selectable) | Section 5 full suite, snapshot comparison identical, rehearsal on a restored copy of production, backup taken, row fingerprints identical |
| **R3** | Activate Makeup in pilot cities (data change, no deploy) | Phase 10 acceptance |
| **R4, R5** | Activate Hair, then Mehendi | Phases 11, 12 |

R2 carries the most risk because identity changes touch existing behaviour. If the review (Phase 1B) finds problems, R2 can be split: registry and identity only, vendor tables later.

Every database release follows your existing checklist: confirm the CLI shows the PP.IN project, take and restore-test a backup, read every pending file, md5 fingerprint the photographer tables before and after, `db push --dry-run`, apply, deploy code after migrations.

---

## 4. Proposed migration numbering

Vendor migrations are unapplied anywhere, so they are renumbered and edited in place. Photographer production objects are changed only in `0073`.

| New number | Content | Source |
|---|---|---|
| 0073 `professional_registry` | `verticals` (moved first); `professional_profiles`; `category_switch_requests`; helper functions; triggers on `photographers` that maintain the registry; backfill of existing photographers with their existing ids; per-account phone guard for photographers; review policy for photographers (role and self-review rule) | **New**; only file that edits live photographer objects |
| 0074 `vendor_core` | `vertical_services`, `vendors` (unique on `(user_id, vertical)`), children, RLS using the registry, grants, guards, vendor triggers into the registry, per-account phone guard | Edited from old 0064 |
| 0075 `vendor_ranking` | As old 0065 | Reuse |
| 0076 `landing_pages_vertical` | `landing_pages.vertical`, `vertical_service_id`, consistency trigger | Old 0066 section 3 and 0067 merged; **old 0066 trigger and `is_photographer_account` change dropped; old 0069 dropped** |
| 0077 `vendor_leads_banner_guard` | As old 0068 | Reuse |
| 0078 `vendor_admin_log` | Audit log (generalised); no claim stamping | Edited from old 0070 |
| 0079 `category_switch` | Request, approve, reject, cancel functions; cooldown and override; `profile_is_gone()` | New |
| 0080 `vendor_sponsored` | Sponsored placement parity for vendors | New |
| 0081 `admin_delete_account` | One function deleting all profiles of an account | New; replaces `admin_delete_vendor` |

Each has a rollback script in `supabase/rollback`, as today.

---

## 5. Test strategy

Layers used in every phase: **SQL and RLS suites** (rolled-back transactions as anon, owner, other user, admin), **application suites** (HTTP against a built app with stubbed storage), **browser suites**, **SEO and snapshot suites**, and a **load run** before launch.

**Photographer snapshot suite** (replaces the old "files untouched" allow-list): extend the branch's `compare-photographer-pages.mjs` to record, before the first change and after every phase, for a fixed fixture set: status code, `Cache-Control`, canonical, robots, title, description and JSON-LD of the home page, listings, state, city, service, profile and service-profile URLs, `sitemap.xml`, `robots.txt`, `llms.txt`, and the rendered text of each photographer panel page. Any difference fails the phase unless approved.

Existing suites reused: `test-rls`, `test-database`, `test-pricing` (the `npm test` set), `test-auth`, `test-forms`, `test-reviews`, `test-reviews-browser`, `test-security`, `test-admin`, `test-public`, `test-seo`, `test-variants`, `test-cache`, `test-uploads`, `test-bulk-import`, `test-portals-browser`, `load-test`. The registry, identity and switch SQL suites will be added to `npm test` so CI runs them.

---

## 6. Phase detail

Hours are my active working time and include the phase's tests. They exclude your review, approvals, access, content and waiting.

### Phase 0: preserve, verify production, release `main` (4 to 8 h)

**Scope:** you preserve `c:/tmp/pp-mua` (commit it on the branch or copy it). I verify production once PP.IN access works: applied migrations against the repository, the application database role, backup and restore, then release.
**Files:** none changed; deployment configuration and `docs/OPERATIONS.md` only.
**Tests:** existing suites, health check, sign-in smoke test for each role.
**Acceptance:** `projects list` shows PP.IN; a backup is restored into a separate environment; production matches the repository; migrations 0062, 0063, 0070 to 0072 applied with identical row fingerprints; health green.
**Risks:** unknown production state; wrong Supabase account.

### Phase 1: integration branch and port skeleton (4 to 8 h)

**Scope:** you create a new branch from released `main`. I copy files from `c:/tmp/pp-mua` (read-only source) by area. Nothing is merged and the old branch is untouched.
**Reuse directly (copy):** `src/db/schema/{verticals,vendors,vendor_packages,vendor_content}.ts`; `src/lib/{vertical-adapter,photographer-adapter,public-vendor,vendor-queries,vendor-seo,vendor-jsonld,vendor-metadata,verticals-server,landing}.ts`; `src/components/Vendor*.tsx`; `src/components/vendor-panel/*`; `src/app/api/vendor/*`; `src/app/(site)/mobile-makeup-artists/*` and the q-variant copies; admin vendor files (`src/app/admin/vendors/*`, `vendor-actions.ts`, `src/lib/admin-vendors.ts`, import and landing filter components); `docs/VERTICALS.md`; vendor test scripts; `compare-photographer-pages.mjs`.
**Not copied now (rewritten later):** `src/lib/vendor.ts`, `vendor-profile.ts`, `vendor-actions.ts` ownership code, edits to the nine photographer panel files, auth route and `AuthForm` edits, old 0066 trigger, old 0069.
**Tests:** type check and lint; photographer snapshot baseline taken from `main` before anything changes.
**Acceptance:** branch builds; baseline snapshot stored; vendor SQL files renumbered as in section 4 but not yet applied.
**Risks:** merge mistakes in the four formerly conflicting files (`proxy.ts`, `query-variant.ts`, `db/schema/index.ts`, photographer profile page). Mitigation: apply their edits last, in Phase 7.

### Phase 1B: full review and baseline run (8 to 14 h)

**Scope:** read the SQL guards, ownership and upload code line by line; run the old branch's six suites against a throwaway database (not your databases); record findings with severity.
**Acceptance:** written findings; all critical items fixed or scheduled; any piece judged unsound (for example part of `0064`) is marked for rewrite. **Gate:** I re-estimate phases 2 onward from the findings and report back before continuing.

### Phase 2: registry and identity in the database (15 to 22 h)

**Scope:** migrations 0073 and 0074 (section 4), Drizzle schema, helper functions `active_profile_of`, `owns_active_profile`, `is_review_capable_account`, rollbacks.
**New files:** `supabase/migrations/0073_*`, `0074_*` and rollbacks; `src/db/schema/{professional_profiles,category_switch_requests}.ts`; edit `src/db/schema/index.ts`.
**Existing production objects touched (0073 only):** the function behind the photographer phone guard, the photographer review insert policy, new triggers on `photographers`.
**Tests (new `scripts/test-registry.mjs`, extend `test-rls`, `test-database`, `test-vendor-db`):**

- backfill creates exactly one registry row per photographer with the same id;
- inserting a photographer by any path creates its registry row;
- a second active profile for the same account is rejected;
- archived profiles cannot be edited by the owner (existing `*_content_locked`);
- a person can reuse their own phone number, not another person's;
- customers and professionals can review, admins cannot, nobody can review their own profile;
- all pre-existing photographer policy behaviour is unchanged.

**Acceptance:** all suites green; photographer table fingerprints identical before and after the migration on a restored copy of production; rollback restores the previous behaviour.
**Risks:** the photographer trigger or backfill behaves differently from expected; policy change affects reviews. This is the highest-risk phase.

### Phase 3: application identity layer (10 to 17 h)

**Scope:** replace claim-based category logic with database truth; unify login; reverse the customer-with-reviews rule; let professionals review.
**New:** `src/lib/identity.ts` (`activeProfile`, `requireProfile`, `asProfile`), a `becomeProfessional` server action.
**Refactor:** `src/lib/auth.ts`; `src/lib/photographer.ts` (`requirePhotographer`, `asPhotographer` keep photographer behaviour); `src/app/api/auth/{login,register,verify,google}/route.ts`; `src/app/auth/callback/route.ts`; `src/lib/auth-email.ts` (remove the "already registered as another account" refusal); `src/components/AuthForm.tsx` (no category choice); `src/components/Reviews.tsx`; `src/app/(site)/phone-photographers/p/[slug]/actions.ts`; `src/app/(site)/reviewer/reviews/page.tsx`; `src/proxy.ts` area gating for the reviewer pages; `AccountMenu.tsx`, `MobileMenu.tsx`; vendor ownership code (`vendor.ts`) rewritten on `activeProfile`.
**Tests:** update `test-auth`, `test-reviews`, `test-reviews-browser`, `test-security`; new `test-identity.mjs`.
**Acceptance:** a customer who has reviewed can become a professional; a professional can review another professional's package; self-review is refused in the database and the page; existing photographer, customer and admin logins and sessions work unchanged; login works from either portal page for customer and professional roles; admin login unchanged.
**Risks:** stale sessions after a role upgrade (refresh the session in the same action); missed role checks (12 `verticalOf` uses are removed rather than ported).

### Phase 4: category selection and profile creation (10 to 15 h)

**Scope:** after login a professional with no active profile chooses a category; the profile is created in that category and setup begins.
**New:** `src/app/photographer/category/page.tsx`; `selectCategory` server action; rewritten `src/lib/vendor-profile.ts`.
**Refactor:** `src/app/api/auth/verify/route.ts` and `callback/route.ts` (stop creating a photographer row at signup); `panelGate()` in `src/lib/photographer.ts` (no active profile means send to category selection); `src/app/photographer/setup/page.tsx` (photographer or vendor setup by active category); `src/components/vendor-panel/Setup.tsx` reused.
**Tests:** new `test-category-selection.mjs` and a browser run: register, verify, log in, choose Photographer, complete setup; the same for another category (when active in a test database); a returning photographer is not asked again.
**Acceptance:** new professional lands on category selection; only active categories are listed; one active profile enforced; existing photographers go straight to the dashboard as today.
**Risks:** photographer onboarding regression; mitigated by snapshots and the browser suite.

### Phase 5: shared dashboard shell (8 to 16 h)

**Scope:** one shell, a section registry, category modules.
**New:** `src/lib/panel/registry.ts` (sections and per-category components), a thin section route.
**Refactor:** the nine photographer panel files (`dashboard`, `profile`, `services`, `portfolio`, `reviews`, `settings`, `setup`, `layout`, plus the deactivated page) now call the registry; `PanelShell.tsx` receives its title and navigation from it.
**Reuse:** all photographer panel components as they are; `vendor-panel/*` components become the default module.
**Tests:** photographer panel snapshots before and after; `test-portals-browser`; the vendor panel browser suite on a test category.
**Acceptance:** photographer panel output is identical to baseline; a vendor panel renders from the same shell; adding a section requires one registry entry.
**Risks:** regression in the live photographer panel.

### Phase 6: switching, cooldown, 410 Gone (15 to 24 h)

**Scope:** vendor requests a switch; admin approves or rejects; old profile archived; new profile pending; 410 for the old public pages.
**New:** migration 0079 (functions, cooldown, override, `profile_is_gone`); `src/components/panel/SwitchCategory.tsx` (settings section); `src/app/admin/category-switches/page.tsx` and `src/app/admin/switch-actions.ts`; `src/app/gone/page.tsx` (noindex); `gone` added to reserved slugs.
**Refactor:** `src/proxy.ts` (answer 410 for archived profile URLs of any category, no edge caching); admin layout menu.
**Tests:** new `test-category-switch.mjs` and `test-gone.mjs`:

- cooldown refuses within 90 days (C1), allows after, allows for a never-approved profile, override requires an admin and a reason and is logged;
- row fingerprints of the old profile and its children, portfolio, reviews and file references are identical after a switch;
- reviews do not move; the old reviews reappear if the profile is reactivated;
- only one open request per account; concurrent approvals are safe;
- old public URLs return 410 with `noindex`, never-existing URLs 404, admin-deactivated profiles keep 404 (C3); sitemap and listings omit the archived profile.

**Acceptance:** an end-to-end switch on a restored copy of production changes nothing about the old profile except visibility; the new profile appears in the admin approval queue as pending; 410 verified for a photographer and a vendor URL.
**Risks:** data loss (no row is moved or deleted); search engines treat 410 as permanent, so a later switch back is slower to re-index (accepted, C3).

### Phase 7: generalise routes, SEO, city redirects, parity (9 to 16 h)

**Scope:** a new category needs config and thin route files only.
**Refactor:** `src/proxy.ts` (loop over `VERTICALS`; city-rename redirect for every category base path, decision 10); `src/lib/query-variant.ts`; `src/lib/edge-cache.ts`; `src/lib/cache-tags.ts`; `src/lib/resolve.ts` (reserved slugs derived from config); `src/app/sitemap.ts` and `src/lib/sitemap-data.ts` through the adapters; `src/app/llms.txt/route.ts`; `SiteFooter.tsx`, `MobileMenu.tsx`, `SiteHeader.tsx` (links from config); admin menu from config; `src/lib/verticals.ts` (key type opened).
**New:** migration 0080 and the vendor tab of the ranking admin for sponsored placements.
**Tests:** extend `test-variants`, `test-cache`, `test-seo`, `test-public`; a test that a renamed city redirects category URLs; `test-verticals.ts` proves a dummy category appears in routes, sitemap and menus from config alone.
**Acceptance:** photographer snapshots identical; Makeup pages unchanged from the old branch's behaviour; Hair and Mehendi can be added by config.
**Risks:** `proxy.ts` is the most sensitive shared file; every edit is covered by snapshots.

### Phase 8: account deletion and admin parameterisation (3 to 6 h)

**Scope:** one admin function deletes an account with all its profiles and registry rows and returns image URLs for purge; remove `admin_delete_vendor`; admin create-vendor works through the registry.
**New:** migration 0081. **Refactor:** `src/app/admin/actions.ts`, `src/app/admin/vendor-actions.ts`, `src/lib/admin-vendors.ts`.
**Tests:** deleting a one-profile and a multi-profile account leaves no orphan rows and no file references; admins only.
**Acceptance:** existing photographer deletion behaviour unchanged.
**Risks:** destructive path; covered by rehearsal on a copy only.

### Release 2 (included in the hours of phases 1 to 8; section 3)

### Phase 10: Makeup launch (6 to 12 h plus your content)

**Scope:** activate the category in pilot cities; seed services; content; QA; load test.
**Tests:** `test-seo`, sitemap eligibility (threshold of three vendors), load run after migration 0059 and again at launch, moderation queue check.
**Acceptance:** index thresholds met in pilot cities; sitemap lists only eligible pages; load target met; vendors can register, choose Makeup, complete setup, get approved, appear publicly.

### Phase 11: Hair (4 to 8 h) and Phase 12: Mehendi (3 to 6 h)

**Scope:** rows in `verticals` and `vertical_services`, config entry (fields, thresholds), thin route files, content, QA. No new tables.
**Acceptance:** launched with config only; record any code edit that was needed; then decide whether to move category definitions to data.

### Phase 13: discovery, SEO and monetisation (20 to 38 h, later)

Cross-category search read model if needed, sitemap index per category, brand copy and JSON-LD, analytics rollups, load work. Planned separately after launches.

---

## 7. Effort summary

| Phase | Hours |
|---|---|
| 0 Preserve, verify, release `main` | 4 to 8 |
| 1 Integration branch and port skeleton | 4 to 8 |
| 1B Full review and baseline run | 8 to 14 |
| 2 Registry and identity (database) | 15 to 22 |
| 3 Application identity layer | 10 to 17 |
| 4 Category selection | 10 to 15 |
| 5 Dashboard shell | 8 to 16 |
| 6 Switching, cooldown, 410 | 15 to 24 |
| 7 Generalise routes, SEO, parity | 9 to 16 |
| 8 Account deletion and admin | 3 to 6 |
| **Foundation (phases 0 to 8)** | **86 to 146** |
| 10 Makeup launch | 6 to 12 |
| 11 Hair | 4 to 8 |
| 12 Mehendi | 3 to 6 |
| **Through Mehendi** | **99 to 172** |
| 13 Discovery, SEO, monetisation | 20 to 38 |
| **Everything** | **119 to 210** |

Add about 15 percent contingency to the foundation until Phase 1B reports. These figures are higher than my last report's foundation range (75 to 125 hours for the same scope) by about 7 to 13 hours, because the 410 Gone page, the cooldown with admin override, unified login and unified account deletion were previously only partly counted. Confidence: medium, except Phase 0 and Phase 10, which depend on production and supply.

V2 note (not in scope): allowing several active categories means dropping one index, returning a list from `activeProfile`, a profile switcher in the shell and per-profile routing. Rough estimate 15 to 25 hours, low confidence.

---

## 8. Blockers and decisions needing your approval

**Blockers (nothing starts without these):**

| ID | Item | Owner |
|---|---|---|
| B1 | Preserve `c:/tmp/pp-mua` (commit on the branch or copy it) | You |
| B2 | Restore the Supabase CLI login to the PP.IN account | You |
| B3 | Decide the hosting provider and a staging environment (needed to rehearse Release 2) | You |
| B4 | Confirm the backup or point-in-time recovery state | You and me |
| B5 | Create the new integration branch from released `main` (you control Git) | You |

**Decisions to confirm before Phase 3:** C1 to C5 in section 1.

**Decisions needed before Release 3 (not before development):**

| ID | Item |
|---|---|
| D1 | Copy changes: the "Become a Photographer" calls to action in about eight places (header, footer, mobile menu, earn page, about page, join banner) become category-neutral ("Become a professional") |
| D2 | Brand copy and structured data wording for non-photography categories |
| D3 | Which categories appear in selection at Release 2 (I assume only Photographer) |
| D4 | Hair and Mehendi service lists and package fields (needed before Phases 11 and 12) |
| D5 | Pilot cities and supply plan for Makeup |

---

## 9. Out of scope and deferred

Vendor localities and vendor slug redirects (decision 9); multiple active categories (V2); messaging, bookings, orders and payments; phone number hiding; search read model; database-defined category definitions (decide after Mehendi); moving photographers into `vendors`; renaming `/photographer/...` panel URLs.

## 10. Guardrails during implementation

- The old branch and worktree are never modified or deleted by me. I read from `c:/tmp/pp-mua` and write only to the new integration branch you create.
- Nothing is applied to production without a restored-copy rehearsal, a fresh backup, fingerprints before and after, and your explicit approval for each push.
- No destructive database statement runs anywhere except inside rolled-back test transactions and on throwaway databases.
- Every phase ends with the snapshot comparison and the suites listed above, and I report results before starting the next phase.
- After Phase 1B I stop and report, because that review is the point where this plan may change.
