# PhonePhotography.in: configuration-driven category architecture (revision)

Date: 2026-12-23. Architecture revision only. I changed no code, database schema, migration or configuration. This revises `PP_IN_IMPLEMENTATION_ROADMAP.md` for your clarification that each category must have its own configurable signup/profile fields, package fields, search filters and service taxonomy, managed by admins, on one shared marketplace.

**Labels:** [Verified] checked in the repository or the Makeup branch today; [Proposal] my design or estimate; [Decision] needs your approval.

**Limits:** estimates are my own working hours (no review, content or waiting time). The Makeup branch was reviewed for structure only; Phase 1B still reviews it in full.

---

## 1. Summary

Your requirement is achievable and fits the architecture you approved. It changes **one earlier decision** and adds **one new area of work**:

- **Changed:** I earlier proposed keeping category definitions in code until after Mehendi, then moving them to the database. With four categories at launch and admin-managed configuration as a requirement, that gate is no longer sensible. **Category configuration lives in the database from the start.**
- **New:** a **category console** in the admin panel (categories, services, profile fields, package fields, filters, preview, publish), plus a **filter engine** in search and **profile-level fields** (which do not exist yet on the Makeup branch).
- **Unchanged:** everything else you approved (one account and registry, category after login, switching, 410, phone per account, review rules, photographer protection).

**Cost:** about **60 to 100 hours** more than the approved plan, so the foundation (Release 2) is about **147 to 246 hours** instead of 86 to 146 (section 10). Each later category then becomes admin data entry plus testing (about 3 to 8 hours), not development.

**Honest limit:** configuration can only combine the field and filter **kinds** the platform supports. A category that needs a genuinely new behaviour (hourly slots, per-hand pricing logic, milestones) needs a developer to add one new kind, once, after which every category can use it.

---

## 2. What stays, what changes

### 2.1 Unchanged

| Decision | Status |
|---|---|
| One application, database, authentication, admin, dashboard framework | Unchanged |
| `professional_profiles` registry, maintained by triggers, existing photographer ids reused | Unchanged |
| One active category per account (V2: several), category chosen after login | Unchanged |
| Admin-approved switching, 90-day cooldown with override, 410 for switched profiles, new profile starts pending | Unchanged |
| Phone unique per account; customers and professionals review, no self-review | Unchanged |
| Photographer tables, ids, URLs, SEO, workflows untouched | Unchanged (and strengthened, section 8) |
| City-rename redirects for category URLs; localities and vendor slug redirects deferred | Unchanged |
| Release plan (Release 2 with new categories inactive), testing in the isolated copy, no activation without your approval | Unchanged |
| Common profile layout, portfolio, reviews, contact tracking, analytics, package card design | Unchanged (they consume configuration, they are not duplicated) |

### 2.2 Adjusted

| Earlier decision | Now |
|---|---|
| Category definitions in the `VERTICALS` code constant until after Mehendi | **Database tables**, edited in the admin console. Code keeps only the catalogue of supported field and filter kinds and their validators |
| One thin route folder per category, generated from config | **One dynamic route family** driven by the category registry. No new folder, no deploy for a new category. The photographer folder stays as it is |
| Package-level attributes only | Add **profile-level attributes** (specialisation, experience, occasions, styles) |
| Flat services | **Services with subcategories**, plus three flags per service: use in signup, use in package creation, use in search filters |
| Makeup config in TypeScript | Makeup's ten package fields become **database rows**, and its profile fields and filters are added as rows |
| "Adding Hair or Mehendi is config" (a code edit) | Admin data entry, followed by test and approval in the console |
| Admin: vendor queue and switch queue | Add a **Categories** section (section 6) |

---

## 3. What "configuration-driven" means here

**Verified starting point:** the Makeup branch's package form already renders its category fields from a config list (`vendor-panel/PackageForm.tsx` reads `VERTICALS[vertical].attributes`), and the validator and card-fact helper (`validateAttributes`, `attributeFacts`) already take a field list. So the shape is right; the source of the list moves from a code constant to the database.

**Verified gaps on the branch:**

- vendors have **no profile attributes column** (only `vendor_packages.attributes`);
- vendor listings filter only by state, city, service, tier and text, with **no category filters**;
- `vertical_services` is flat, with no parent and no usage flags;
- the shared search page (`/search`) and its filters (`SearchFilters`, `FiltersBar`) are **photographer-only**.

### 3.1 Supported kinds (the vocabulary configuration can use)

| Used for | Kinds |
|---|---|
| Field (profile or package) | text, long text, whole number (with unit and min/max), yes/no, single choice, multiple choice, service picker (from the category's services) |
| Filter | single choice, multiple choice, yes/no toggle, number range, plus built-ins: service, location (state, city), price band, rating, text search |
| Display | label and value pair, chip list, yes/no phrase; shown on the card, on the profile, or both |

Adding a new kind is a one-time developer task: one input component, one validator, one filter operator. Then every category can use it.

### 3.2 The photographer exception

Photographers keep their hand-built forms, tables and filters. In the category registry the photographer is an entry with `engine = photographer`. It appears in category selection, category admin lists (services link to the existing Master Data screen), and the shared search page, where its **existing** filters (service, location, smartphone, price, tier) are exposed through the same filter-panel contract as built-ins, with no change to their queries or URLs. Its forms are not configurable, as you asked.

Adding configurable fields to photographers (for example specialisation or experience) would require an additive column on a production table. I recommend deferring it ([Decision] D3).

---

## 4. How category configuration is stored

All tables are additive and keyed by category, so one category's rows can never be another's.

### 4.1 Tables [Proposal]

| Table | Purpose | Important columns |
|---|---|---|
| `verticals` (exists on the branch, extended) | The category itself | `key`, `engine` (`photographer` or `vendor`), `status` (`draft`, `active`, `inactive`), label, singular and plural nouns, `base_path`, JSON-LD type, `min_price`, `max_service_areas`, index thresholds (location, combination), `config_revision` |
| `vertical_services` (exists, extended) | Service taxonomy | `parent_id` (one level of subcategories), name, slug, description, banner, heading, intro text, `sort_order`, `status`, **`use_in_profile`, `use_in_packages`, `use_in_filters`** |
| `category_fields` (new) | Profile and package fields | `vertical`, `scope` (`profile` or `package`), `key`, `label`, `kind`, `required`, rules (min, max, max length, unit), `options` (list of value, label, active), `section`, `sort_order`, `show_on_card`, `show_on_profile`, `status` (`active` or `retired`) |
| `category_filters` (new) | Search filters | `vertical`, `key`, `label`, `kind`, `source` (a field key or a built-in), `sort_order`, `status` |
| `vendors.attributes` (new column, jsonb) | Profile field values | validated object, size-limited |
| `vendor_packages.attributes` (exists) | Package field values | as on the branch |

Options live inside the field row (a list), not in a row per option. Values live in the owning row's JSON. That is a definition table plus typed values, not EAV: no row per value, and the platform never builds SQL from configuration text.

### 4.2 Rules that keep stored data safe

| Rule | Why |
|---|---|
| A field `key` and its `kind` never change after publication | Stored values stay readable |
| A field is **retired**, never deleted | Old profiles and packages keep showing their data; new entries do not offer it |
| Option `value` never changes; its label and active flag can | Same |
| Required can be turned on for a live category | Existing profiles are not blocked; they see a prompt on next edit |
| No custom regular expressions from the admin | Avoids slow-pattern attacks |
| Labels and options are always rendered as text | No script injection through configuration |
| Per-category caps: for example 20 profile fields, 20 package fields, 12 filters, 200 options per field | Keeps forms and pages usable |

### 4.3 Example: Makeup as rows (from the branch's config)

Package fields: duration (number, hours), people covered (number), trial included (yes/no), techniques (multiple choice: HD, airbrush, traditional, editorial), products and brands (text), hair styling included (yes/no), saree draping (yes/no), assistants (number), advance percent (number), booking notice days (number). Profile fields to be added: makeup specialisations (multiple choice), occasions covered (multiple choice), years of experience (number). Filters: service (occasion), location, technique, trial included, duration range, years of experience. Hair and Mehendi are defined the same way in the console.

---

## 5. How the shared marketplace consumes configuration

```mermaid
flowchart TB
  ADM[Admin category console] -->|saves| CFG[(verticals, vertical_services, category_fields, category_filters)]
  CFG --> LOAD[Category config loader: typed, cached per category, tagged]
  LOAD --> F1[Signup and profile form renderer]
  LOAD --> F2[Package form renderer]
  LOAD --> D1[Package card: common design, facts from fields]
  LOAD --> D2[Profile page: common layout, facts from fields]
  LOAD --> S1[Search: filter panel and filter query builder]
  LOAD --> R1[Dynamic routes, sitemap, SEO thresholds, cache tags]
  PHO[Photographer adapter: existing forms and filters] --> S1
  F1 --> DATA[(vendors.attributes)]
  F2 --> DATA2[(vendor_packages.attributes)]
```

| Consumer | What it does with the configuration | What stays common |
|---|---|---|
| **Signup and profile form** | Renders the category's profile fields (grouped by section, required ones starred, as your form rules say) after the common basics. Server validation runs the same field definitions | Registration, login, category selection, setup steps and approval |
| **Package form** | Renders the category's package fields next to the common price, level, banner and inclusions. Services offered come from `use_in_packages` | Package record, price rules, moderation |
| **Package card** | Shows the first few fields marked `show_on_card` as label and value pairs | One card design for every category |
| **Profile page** | Shows profile fields marked `show_on_profile` inside the common layout; irrelevant fields never appear because they belong to the category | One profile layout, portfolio, reviews, contact |
| **Search** | Shows the filters of the **selected category**, builds the query from their definitions (containment and range tests on the JSON values, parameterised, keys checked against the allowed list), keeps results layout shared. "All categories" shows only the common filters (location, price, rating, text) | One search page, one results layout, pagination, ranking |
| **Routes and SEO** | Category pages come from one dynamic route family; thresholds, titles and sitemap entries come from the category row | Metadata rules, canonicals, sitemap |
| **Services** | Signup, package form and filters list only services flagged for that use | Service pages and landing pages |

**Caching:** one small config object per category, cached with a tag `config:<category>`. An admin save expires only that tag (the existing invalidation pattern), so one category's edit never flushes another's pages.

**Security of search:** filter keys are checked against the stored definitions; values are bound parameters; JSON paths are never concatenated from request text. Containment search uses a GIN index on `attributes`; range filters on a number field get a targeted expression index added by a developer when that field is first marked filterable (a documented step in the console's publish checklist).

**SEO of filters:** filtered URLs are duplicate views and are not indexed, exactly as photographer filters today. The existing variant system encodes filters as a small bit mask; category filters map onto its existing "other filter" bit, so the URL scheme and the regular expression that decodes it do not change.

---

## 6. Admin: the category console

New admin section **Categories**, using the existing admin patterns (forms, audit log, cache invalidation).

| Screen | What the admin can do |
|---|---|
| Category list | See all categories with status; create a category; photographer shown as read-only with links to its existing screens |
| Identity and rules | Label, nouns, base path (checked against reserved and landing-page slugs), JSON-LD type, minimum price, index thresholds |
| **Services** | Select a category; see its services as a tree; add, edit, activate or deactivate; edit name, description, banner, intro; set the three flags (signup, packages, filters) |
| Profile fields | Add, reorder, edit labels and options, mark required, mark card/profile display, retire |
| Package fields | Same |
| Filters | Choose which fields and built-ins become filters, label, order |
| Preview and test | A **draft** category is invisible to the public. An admin creates a test account in it (existing `admin_create_vendor` pattern and "act as" support) and walks through signup, package creation, public pages and search |
| Checks | Automatic lint before approval: at least one active service; every filter points to an existing field; every required field has a label; options not empty for choice fields; base path free; thresholds set; field caps respected |
| Approve and publish | A separate approve action turns `draft` into `active`; audit log entry; only then does category selection offer it |

**Edits to a live category** are limited to safe operations (section 4.2). Unsafe ones are blocked with a message.

**Service management is per category by construction.** Every screen and action takes the category, and every statement filters on both the row id and the category.

---

## 7. How one category is kept from affecting another

| Mechanism | Detail |
|---|---|
| Keys and constraints | Every configuration row has a category and is unique within it; no table is shared between categories |
| Admin writes | Updates match on `(id, category)`; a mismatch changes nothing |
| Database consistency checks | A vendor's service and a package's service must belong to the vendor's category. [Verified] The branch enforces this for non-admin inserts only (`guard_vendor_service_active`), so admin writes need the same check |
| Cache | Tags and keys are per category |
| Tests | An isolation suite changes category A (fields, options, services, filters) and proves category B's configuration, public pages and search results are byte-identical |
| Copying | "Clone from another category" copies rows; it never links them, so later edits stay independent |

### 7.1 Introducing a new category (the procedure)

1. Define requirements (outside the system).
2. Console: create the category as `draft`; set identity and rules.
3. Add services and subcategories; set their three flags.
4. Add profile fields, package fields and filters.
5. Run the automatic checks.
6. Test with a test account in preview: signup, profile, package, public pages, search, card.
7. Approve: `draft` becomes `active`, you approve the launch explicitly, and it appears in category selection and the sitemap rules.

No developer, build or deploy is needed unless a new field or filter **kind** is required.

**Acceptance test for this requirement:** create a made-up category entirely through the console, with different fields and filters from Makeup, and prove the full journey works with zero code changes and with the photographer and Makeup outputs unchanged.

---

## 8. Photographer protection

- The photographer code path stays as built; the shared pieces only read its existing behaviour through the adapter.
- No photographer table, id, URL or filter query changes.
- The photographer snapshot suite (status, headers, canonical, JSON-LD, sitemap, panel text) runs after every phase.
- The dynamic route family never matches `/phone-photographers/...`, because explicit routes win over dynamic ones in Next.js. [Verified] The existing `/[slug]` landing route is a single segment, so I extend it to look at categories first and keep landing pages working.

---

## 9. Risks and trade-offs

| Risk | Mitigation |
|---|---|
| More moving parts than code config: stored config can be edited into a bad state | Draft, checks, preview, approval; safe-edit rules; audit log; config cached with a last-known-good fallback |
| Anyone with admin rights can publish a thin or odd category | Index thresholds, noindex until supply; approval step; later optional two-person approval |
| Owner can write odd JSON through the database interface | App validation is primary; add a database trigger that checks `attributes` against the stored definitions (optional hardening, 8 to 14 hours) |
| Filters slow at scale | GIN index plus targeted expression indexes; limit of 12 filters; cached result pages for common combinations |
| Broad request matching for dynamic categories | The proxy keeps a small in-memory list of category base paths and exits immediately for other paths |
| Scope creep: new kinds requested often | Keep the kind catalogue small; each new kind is a deliberate developer task |
| Cost | Staged option below |

**Alternative considered (cheaper):** keep category definitions in code and let admins manage only services. It saves about 50 to 70 hours now, but every new category then needs a developer change and deploy (2 to 3 hours each), which conflicts with your requirement. Not recommended.

**Staged option:** release 2 ships the database-backed read path, forms, search and a **services console**, with fields and filters for the first three categories entered by migration; the field and filter **editor screens** follow after release. This removes roughly 10 to 16 hours from the pre-launch path.

---

## 10. Revised roadmap and effort

My working hours, tests included.

| # | Phase | Dependencies | Hours |
|---|---|---|---|
| 0 | Preserve, verify production, release `main` | B2 to B4 | 4 to 8 |
| 1 | Integration branch and port skeleton | 0 | 4 to 8 |
| 1B | Full review of the Makeup work (also reviews the config design against the code) | 1 | 8 to 14 |
| 2 | Registry and identity (database), with the extended `verticals` | 1B | 15 to 22 |
| 3 | Application identity layer | 2 | 10 to 17 |
| 4 | Category selection (reads categories from the database) | 3 | 10 to 15 |
| 5 | Dashboard shell and section registry | 3 | 8 to 16 |
| **C1** | **Config schema, kind catalogue, typed loader and cache; Makeup config moved to rows** | 2 | **10 to 16** |
| **C2** | **Dynamic forms: profile fields (new column), package form, card facts, profile display** | 5, C1 | **14 to 22** |
| **C3** | **Search and filters: filter definitions, panel, query builder, indexes, URL and SEO rules, shared search shell** | C1 | **16 to 26** |
| **C4** | **Category console: categories, services tree and flags, fields, filters, checks, preview, approve, audit, isolation tests** | C1 | **20 to 34** |
| **C5** | **Dynamic route family, proxy matcher, sitemap, cache and city-rename redirects per category** (replaces the old "generalise routes" phase 7) | C1, C3 | **10 to 18** |
| 6 | Switching, cooldown, 410 Gone | 4, 5 | 15 to 24 |
| 8 | Unified account deletion and admin parameterisation | 6 | 3 to 6 |
| | **Release 2: foundation, new categories inactive** | | **147 to 246** |
| 10 | Makeup go-live (admin entry, test, approve, pilot cities, load run) | R2, approval | 6 to 12 |
| 11 | Hair (console entry, test, approve) | 10 | 4 to 8 |
| 12 | Mehendi | 11 | 3 to 6 |
| | **Through Mehendi** | | **160 to 272** |
| 13 | Cross-category discovery, SEO, monetisation | 12 | 20 to 38 |
| | **Everything** | | **180 to 310** |
| opt | Database validation trigger and console polish (version history, clone, richer preview) | C4 | +8 to +14 |

The approved plan's Release 2 was 86 to 146; the revision adds **61 to 100 hours**. Add about 15 percent contingency until Phase 1B reports. Confidence: medium for C1 and C5, lower for C3 and C4 because their scope depends on how rich you want the console.

### Phase acceptance (new phases)

| Phase | Acceptance |
|---|---|
| C1 | Makeup's config loads from rows and matches the old code config field for field; the loader returns the same result on repeat and after a save; photographer snapshots unchanged |
| C2 | Signup, setup, package form, card and profile render each kind; server validation rejects bad input for every kind; required fields starred; no irrelevant fields shown; keyboard and mobile checks pass |
| C3 | Each filter kind returns correct results on fixtures; injection attempts through keys and values change nothing; filtered URLs are not indexed; photographer search unchanged; shared search layout identical across categories |
| C4 | A category can be created, populated, checked, previewed and approved through the console only; unsafe edits to a live category are refused; every change is audited; **isolation suite proves other categories are byte-identical** |
| C5 | A category created in the console serves its pages without a code change or deploy; existing and photographer URLs unchanged; sitemap lists only eligible pages; renamed city redirects work for every category path |

---

## 11. Decisions and assumptions for you

| ID | Question | My recommendation |
|---|---|---|
| D1 | Approve database-stored category configuration from the start (instead of code until after Mehendi)? | Yes |
| D2 | Full console for fields and filters before Release 2, or the staged option (services console first, field and filter editor after)? | Staged option if you want the earliest Makeup launch; full if you want admins to define Hair and Mehendi without me |
| D3 | Add optional configurable fields to photographers (new column on a production table)? | No for now |
| D4 | Keep the three package levels (Basic, Standard, Premium) for every category? | Yes; category-specific tier names later if needed |
| D5 | Approval for publishing a category: one admin or two? | One admin now |
| D6 | The cross-category search page: category chosen first, then filters? | Yes. "All categories" uses only the common filters |
| D7 | Include the optional database validation trigger and polish? | Yes, before the second non-photographer category goes live |

**Assumptions:** the supported kind list in section 3.1 covers your four categories; services have one level of subcategories; labels are English only for now.

Nothing in this document is implemented or authorised. I will wait for your approval of this revision before updating the plan of record.
