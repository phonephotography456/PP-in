# PhonePhotography.in: plan of record (version 2)

Date: 2026-12-23. Planning document only. It supersedes `PP_IN_IMPLEMENTATION_ROADMAP.md` and `PP_IN_CONFIG_DRIVEN_CATEGORY_ARCHITECTURE.md`. I changed no code, database schema, migration, configuration, Git branch or production system. **Nothing here is authorised for development yet.** You will authorise each phase separately.

**Labels:** [Verified] checked in the repository, the Makeup branch or the isolated baseline run; [Proposal] my design or estimate; [Open] needs your answer.

**Limits:** hours are my own working time, tests included, and exclude your reviews, approvals, access, content and waiting. The Makeup branch has had a structural review only; Phase 1B reviews it fully and may change these numbers.

---

## 1. Standing rules

1. One marketplace: one application, database, login, registry, dashboard framework, admin, search, reviews, contact tracking and analytics.
2. Photographer functionality, tables, ids, URLs, SEO, landing pages and workflows stay untouched. Photographer forms stay hand-built.
3. No push, deploy, production migration or category activation (Makeup, Hair, Mehendi) without your explicit approval. You control Git.
4. The old Makeup branch and `c:/tmp/pp-mua` are never merged, modified or deleted. Work is ported into a new branch.
5. Development is authorised phase by phase. I stop after Phase 1B and report.
6. No temporary architecture: whatever Release 2 builds is what the later editor extends.

---

## 2. Decisions register

| Area | Decision |
|---|---|
| Identity | Registry `professional_profiles` (maintained by triggers); one active category per account (V2: several); category chosen after login; customers who reviewed may become professionals; professionals may review (no self-review); phone unique per account |
| Switching | Admin-approved; 90 days from the current profile's activation, never-approved profiles exempt, admin override with logged reason; new profile starts pending (also when switching back); only switched profiles return 410 Gone; history visible to admins only in V1 |
| Active category | Read from the database, not the login token |
| Deferred | Vendor localities, vendor slug redirects, configurable photographer fields (D3), several active categories |
| Included | City-rename redirects for category URLs |
| D1 | Category definitions, services, profile fields, package fields, filters are **database-driven from the start** |
| D2 | **Staged admin**: configuration foundation, database-backed rendering, forms, search and filter engine, and the service console first (Release 2). Field and filter editors follow. All four categories are supported from day one |
| D4 | Basic, Standard, Premium remain the common structure; category-specific fields and inclusions; **vendors are not forced to create all three** |
| D5 | One admin may publish in V1, but **publishing is a separate permission and action from editing and previewing**; every publish is audited |
| D6 | Category-first search; "All categories" uses only common filters; one shared interface and results layout |
| D7 | Database validation trigger approved in principle; scope and effort in section 9; built before the second non-photographer category goes live |
| Extra 1 | Dynamic routes apply only to new categories; photographer routes, landing pages and URLs untouched |
| Extra 2 | Configuration version history and rollback |
| Extra 3 | Category isolation enforced in the application **and** the database, including admin writes |
| Extra 4 | A change in one category never changes another's data, cache, pages or search results |
| Extra 5 | Existing profiles, packages, reviews and portfolios stay readable when fields are retired or configuration changes |
| Extra 6 | Drafts invisible to the public; checks and explicit approval before publishing |
| Extra 7 | No-code acceptance test (section 8) |

---

## 3. Architecture of record

```mermaid
flowchart TB
  subgraph Admin
    SC[Service console - Release 2]
    CV[Category viewer, version history, restore, publish, activate - Release 2]
    ED[Field, filter and category editors - Stage 2]
  end
  SC --> REV
  ED --> REV
  REV[(category_config_revisions: draft, published, superseded)] -->|publish function, admin only| LIVE
  LIVE[(Live tables: verticals, vertical_services, category_fields, category_filters)] --> LOAD[Typed config loader, cached per category]
  LOAD --> FORMS[Profile and package forms]
  LOAD --> CARD[Common card and profile display]
  LOAD --> SEARCH[Shared search: category-first filters]
  LOAD --> ROUTES[Dynamic routes for new categories only]
  PHO[Photographer adapter: existing forms, tables, filters] --> SEARCH
  PHO --> ROUTES2[Existing photographer routes - untouched]
```

**Draft versus live.** The public site and forms read the **live tables** (relational, safe for foreign keys). Edits go to a **draft revision** (a JSON copy of the category's configuration). **Publish** applies the draft to the live tables in one transaction, stores the revision as the new published version and audits it. This is why drafts are invisible and why publishing is a separate act.

### 3.1 Tables [Proposal]

| Table | Purpose |
|---|---|
| `verticals` (extended) | Category identity: key, `engine` (`photographer` or `vendor`), status (`draft`, `active`, `inactive`), labels, `base_path`, JSON-LD type, price floor, thresholds, `config_revision` |
| `vertical_services` (extended) | Services with one level of subcategories (`parent_id`) and the flags `use_in_profile`, `use_in_packages`, `use_in_filters` |
| `category_fields` | Profile and package fields: scope, key, label, kind, required, rules, options, section, order, display flags, status (`active`, `retired`, `hidden`) |
| `category_filters` | Filters per category: key, label, kind, source field or built-in, order, status |
| `vendors.attributes` | Profile field values (new column on the unapplied vendor table; **not** on photographers) |
| `vendor_packages.attributes` | Package field values (exists) |
| `category_config_revisions` | Version history: category, number, status, full configuration JSON, check results, who and when, restored-from |
| `admin_capabilities` | Per-admin permissions `config.edit` and `config.publish` (all current admins get both; split later by data change) |
| Audit log | Existing platform audit log, extended with config actions |

Seeding: the initial configuration of Makeup, Hair and Mehendi enters through the **same publish function** as revision 1. There is no separate seeding path to replace later.

### 3.2 Version history and rollback

- Every publish creates a numbered revision holding the whole configuration (identity, services, fields, filters).
- **Restore** copies an earlier revision into a **new draft** for review, then it is published like any change. History is never rewritten.
- Applying a restore never deletes anything: things added since are **retired or deactivated**, things retired since are reactivated. Field keys and kinds never change, so restores cannot conflict with stored data.
- Checks run before every publish and restore; a failed check blocks it.

### 3.3 Keeping existing data readable (Extra 5)

| Situation | Behaviour |
|---|---|
| Field **retired** | Not offered in forms or filters; values still shown on profiles and cards |
| Field **hidden** | Not shown publicly; owner and admin still see it; data kept |
| Choice option retired | Existing values stay valid and shown; not offered for new entries |
| Service deactivated | Console shows the impact first (profiles, packages and reviews affected) and requires confirmation, because public pages show only active services, as for photographers today |
| Any change | Never deletes data; keys and kinds immutable after first publish |

### 3.4 Isolation (Extras 3 and 4)

**Database level (applies to admins and service roles too):**

- Child rows carry the category and use composite foreign keys, so a vendor's services, packages, portfolio entries and landing-page service must belong to the **same category** as their owner. [Verified] The branch checks this only for non-admin inserts; the composite keys close that gap.
- A filter's source field must be a field of the **same category**.
- Configuration tables accept writes **only** through definer functions that take the category and verify the revision belongs to it. Direct writes are revoked from application roles.
- A row's category cannot be changed after creation.
- Public read policies expose only **active** categories; drafts are readable by admins alone.

**Application level:** every admin action takes the category and matches on `(id, category)`; cache tags and keys are per category (`config:<category>`); search and forms read only the selected category's configuration.

---

## 4. Routes (Extra 1)

- The photographer routes (`/phone-photographers/...`), the landing route `/[slug]`, blog, services and every existing URL are **not edited**.
- New categories are served by an **internal route folder**, in the same pattern the project already uses for `/q-variant/...`: the proxy recognises an **active new category's base path** (a small in-memory list, refreshed from the database) and rewrites the public URL to the internal route; a direct hit on the internal path redirects to the public URL.
- Anything else passes through untouched, so `/[slug]` landing pages keep working. A category base path cannot equal a reserved route or an existing landing slug (checked at creation and publish).
- Edge cache headers for category URLs are set at run time by the proxy using the existing cache policy functions, because the build-time header rules cannot know categories created later.
- City-rename redirects apply to every category base path.

---

## 5. Search (D6)

- One search page and one results layout. The user **chooses a category first**.
- A selected vendor category shows its configured filters; the photographer category exposes its **existing** filters through the same panel (queries and URLs unchanged).
- **All categories** shows only common filters: location, price band, rating, text. Results combine photographers and vendors by interleaving each category's own ranking position. [Proposal] A search read model is a later optimisation, not part of Release 2.
- Filter keys are checked against stored definitions; values are bound parameters; JSON paths are never built from request text. Filtered URLs are not indexed. They map onto the existing "other filter" bit of the URL-variant scheme, so that scheme is unchanged.

---

## 6. Staged delivery

### 6.1 Release 2 scope (Stage 1)

| Included | Not included (Stage 2 or later) |
|---|---|
| Registry, identity, category selection after login, switching, 410, shared dashboard shell | Field editor and filter editor screens |
| Configuration tables, kind catalogue, typed loader, version history, restore, publish and activate flows, capabilities | Category creation screen and identity editor |
| Database isolation constraints and write-only-through-functions | Clone from another category |
| Services console with subcategories and the three flags, impact preview | Preview and test tooling beyond the existing test-account route |
| Category list and read-only viewer of fields and filters, version history screen | Database validation trigger (before the second non-photographer launch) |
| Dynamic forms, card and profile display, retired and hidden handling | |
| Shared category-first search, filter engine, All-categories results | |
| Dynamic routes for new categories, sitemap, cache, city redirects | |
| Seeded configuration for **Makeup, Hair and Mehendi** through the publish function, all inactive | |
| Isolation, version and route test suites; engine acceptance test using a seeded test category | The full no-code test through the admin console |
| Photographer snapshot suite after every phase | |

### 6.2 Stage 2: admin editors (after Release 2)

Field editor, filter editor, category creation and identity editor, richer preview, clone, version diff view. They edit the **same draft revisions** that Release 2 publishes; nothing is migrated or replaced. Ends with the full no-code acceptance test.

### 6.3 Stage 3: launches and hardening

Database validation trigger, then Makeup go-live, Hair, Mehendi, each requiring your explicit approval.

### 6.4 Stage 4

Cross-category discovery improvements, SEO, monetisation.

---

## 7. Phases, dependencies, acceptance and hours

| # | Phase | Depends on | Hours |
|---|---|---|---|
| 0 | Preserve, verify production, release `main` (deferred B2 to B4) | your prerequisites | 4 to 8 |
| 1 | New branch, port skeleton, finish the baseline (unrun suites) | 0 | 6 to 11 |
| 1B | Full review of the Makeup work; **stop and report** | 1 | 8 to 14 |
| 2 | Registry and identity (database) | 1B | 15 to 22 |
| 3 | Application identity layer | 2 | 10 to 17 |
| 4 | Category selection | 3 | 10 to 15 |
| 5 | Dashboard shell and section registry | 3 | 8 to 16 |
| C1 | Config schema, isolation constraints, kind catalogue, loader and cache, revisions and publish function | 2 | 14 to 24 |
| C2 | Dynamic forms, profile attributes, card and profile display, retired and hidden handling | 5, C1 | 16 to 25 |
| C3 | Search and filters, All-categories results, URL and SEO rules | C1 | 20 to 32 |
| C4a | Admin: capabilities, services console, category viewer, version history and restore, publish and activate, checks, audit | C1 | 30 to 48 |
| C5 | Dynamic routes, proxy, sitemap, run-time cache headers, city redirects | C1, C3 | 12 to 20 |
| S | Seed configuration for Makeup, Hair, Mehendi (needs your requirements) | C4a | 6 to 10 |
| 6 | Switching, cooldown, 410 Gone | 4, 5 | 15 to 24 |
| 8 | Unified account deletion and admin parameterisation | 6 | 3 to 6 |
| | **Release 2** | | **177 to 292** |
| E | Stage 2 admin editors and the full no-code test | R2 | 16 to 28 |
| V | Database validation trigger (section 9) | R2 | 8 to 14 |
| L1 | Makeup go-live | R2, approval | 6 to 12 |
| L2 | Hair go-live | V, L1 | 4 to 8 |
| L3 | Mehendi go-live | L2 | 3 to 6 |
| D | Discovery, SEO, monetisation | L3 | 20 to 38 |
| | **Everything** | | **234 to 398** |

Add about 15 percent contingency to Release 2 until Phase 1B reports (a top case near 335 hours). Confidence: medium for most phases; lower for C3, C4a and Phase 0.

**Why Release 2 grew** from 147–246 in my last revision to 177–292: version history and restore, an explicit draft and publish workflow with separate permissions, database-level isolation (composite keys, function-only writes), run-time cache headers for categories created after the build, seeded configuration for all four categories, the All-categories search, and finishing the baseline.

### Acceptance criteria

| Phase | Done when |
|---|---|
| 1 | New branch builds; baseline results for every suite recorded; photographer snapshot baseline stored |
| 1B | Written findings with severity; critical items fixed or scheduled; updated estimates delivered to you |
| 2 | Registry matches existing photographers and vendors one to one; one active profile enforced; phone rule per account; photographer fingerprints identical; rollbacks restore previous behaviour |
| 3 | Customer with reviews can become a professional; professionals can review; self-review refused in database and page; existing sessions and logins unchanged |
| 4 | Only active categories listed; new professional chooses a category after login; photographers unaffected |
| 5 | Photographer panel output identical to baseline; vendor panel renders from the same shell |
| C1 | Makeup configuration loads from rows and equals the branch's configuration field for field; cross-category writes are rejected **by the database for any role**, including admin; a restored revision reproduces the earlier configuration exactly |
| C2 | Every field kind renders, validates server-side and displays on card and profile; required fields starred; retired and hidden fields behave as section 3.3; irrelevant fields never appear |
| C3 | Each filter kind returns correct results; injection attempts through keys and values change nothing; photographer search unchanged; same layout in every category; All-categories uses only common filters |
| C4a | Services are managed per category with subcategories and flags; deactivation shows its impact; edit, publish and activate are separate permissions and all audited; drafts invisible to anonymous users at the database level; a restore never deletes data |
| C5 | A seeded new category is served without code or deploy; `/phone-photographers/...`, `/[slug]` landing pages and all existing URLs return identical responses; direct hits on the internal route redirect; city renames redirect |
| S | All four categories defined; Makeup, Hair, Mehendi are inactive and invisible to the public |
| 6 | Switch rehearsal on a restored copy: old profile, reviews, portfolio and files unchanged; cooldown and override audited; 410 only for switched profiles |
| 8 | Deleting one- and multi-profile accounts leaves no orphans |
| E | **No-code acceptance test passes** (below) |
| V | Section 9 acceptance |

---

## 8. No-code acceptance test (Extra 7)

**Release 2 gate (engine test):** a test category is added to the database as a seeded configuration (no code change) with fields, filters and services different from Makeup; its full journey runs: signup, profile, package, card, public pages, filtered search, sitemap rules, routes. Photographer and Makeup outputs are compared before and after and must be byte-identical.

**Stage 2 gate (the full test you specified):** a completely new test category is created **through the admin console only**, with its own services, profile fields, package fields and filters; it is checked, previewed, approved and activated; a test vendor completes the whole journey; the photographer and Makeup outputs, caches and search results are proven unchanged; no code, build or deploy is involved.

---

## 9. Database validation trigger (D7): scope and effort

Reported separately, as requested.

| Item | Detail |
|---|---|
| Applies to | Writes to `vendors.attributes` and `vendor_packages.attributes`, for every role including admin |
| Checks | Object shape and size; every key belongs to a field of **that category and scope**; type, range, length and unit rules per kind; choice values belong to the field's options (an unchanged existing value of a retired option is allowed); at the moments that matter (profile submission, package publication), required fields are present |
| Not checked | Photographer data (unchanged, as decided) |
| Cost per write | One small indexed read of the category's field definitions |
| Risk | A trigger bug blocks saves; mitigated by tests on every kind and a rollback script |
| Effort | **8 to 14 hours** including tests |
| When | Before the second non-photographer category (Hair) goes live |
| Acceptance | Invalid keys, types, ranges and options are rejected through the application and through a direct database write; valid data and retired values still save; the same checks give the same answers as the application validator on a shared test list |

---

## 10. Baseline status and items that need separate approval

From the isolated baseline run on `main@f8aed39` (Postgres 17.12, production build 95 s, no build warnings): groups A to D pass except `test-seo` (233 pass, 4 fail from stale expectations), `test-portals-browser` (45 pass, 1 stale selector), `test-forms` passes (63). Not yet run: `test-uploads`, `test-reviews-browser`, `test-cms-browser`, `test-cache-browser`, the ranking suites. Findings:

| Finding | Needs your approval to |
|---|---|
| Four stale `test-seo` expectations and one stale selector in `test-portals-browser` | Update the tests |
| CI starts Supabase without a Postgres version pin; on 17.6 `test-database` crashes the database | Pin the version in CI |
| Suites depend on seed data and a cleared login rate-limit bucket | Document or script the test setup |
| Tests run `next start` while production uses the standalone server | Decide whether to test the standalone server |

None of these has been changed.

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| More machinery than code-based configuration | Draft and publish separation, checks, version history, tests |
| Proxy rewriting for new categories touches the shared proxy | Applies only to registered base paths; photographer and landing snapshots after every change |
| Configuration made editable by admins can produce thin pages | Index thresholds, noindex until supply, explicit activation |
| Release 2 is large | Phases authorised one at a time; stop after 1B; Release 2 can be split (registry and identity first) if the review demands it |
| Production state unknown | Phase 0 first |
| Estimates | Revised after Phase 1B |

---

## 12. Open items for you

| ID | Item |
|---|---|
| O1 | Requirements for Hair and Mehendi (fields, filters, services) and confirmation of Makeup's, needed before phase S. Bring them whenever ready; they do not block earlier phases |
| O2 | Confirm retired, hidden and deactivated-service behaviour in section 3.3 |
| O3 | Confirm all current admins receive both `config.edit` and `config.publish` for V1 |
| O4 | Approve fixing the baseline items in section 10 (separately from development) |
| O5 | Prerequisites B2 to B4 (Supabase access to PP.IN, hosting and staging, backup state), when you choose to start Phase 0 |

---

## 13. How we proceed

1. You review this document and give final approval of the plan of record.
2. You authorise a phase; I do only that phase, report results against its acceptance criteria and the baseline, and wait.
3. Hard stops: after Phase 1B (full findings and re-estimate), before Release 2 deployment, before any production migration, before any category is activated.
