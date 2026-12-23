# PhonePhotography.in: marketplace architecture reassessment

Date: 2026-12-23. Read-only review. No code, schema, migration, Git state, data or configuration was changed. The only files created are this report and the two earlier reports (all uncommitted, untracked).

This report **supersedes** `PP_IN_MARKETPLACE_ARCHITECTURE_PROPOSAL.md` where they differ. Section 3 lists every earlier claim I re-checked, and two that I now correct.

**Labels**

- **[Verified]** checked in source, git or the local database on 2026-12-23.
- **[Recorded]** written in project documents or the earlier audit, not re-verified here.
- **[Recommendation]** my proposal for the product direction you confirmed.
- **[New]** a recommendation that exists only because of your updated decisions.
- **[Product question]** needs your answer (section 17.4).

**Limits**

- Production was not inspected (the Supabase CLI on this machine is logged into another account). Local and production are not assumed to match.
- "Verified" for the makeup branch means I read the SQL and the ownership code paths named below, not every line of its 6,700 added lines.
- Statements about Fiverr and Etsy are general, publicly known architectural principles. I did not research their internals and cannot verify them from this environment. I use them only as a lens.
- No tests, builds or load runs were done.

---

## 1. Executive summary

**Verdict: your direction is right. Approve it with six changes. Do not merge the makeup branch yet.**

Your confirmed decisions describe a **hybrid shared marketplace**: one platform, identity, dashboard framework and admin, with category-specific modules and data. That is the right architecture for your situation. It is not Approach A (separate systems), and it must not become Approach B (one universal table).

Where the existing codebase falls short of those decisions, and what to change:

| # | Finding | Evidence | Change |
|---|---|---|---|
| 1 | **Category switching is impossible on the makeup branch without losing or corrupting data.** A person can have only one vendor row (`vendors_user_id_unique`) and its `vertical` cannot be changed by the owner (guard trigger). A switch to another category would mean rewriting the row under packages and services that belong to the old category. | `0064_vendor_core.sql` lines 90, 326 | Keep **one profile row per account per category**, with an `active` or `archived` lifecycle. Never move or rewrite rows on a switch |
| 2 | **The active category lives in a login token claim, not in the database.** `verticalOf(user)` reads `app_metadata.vertical`; every panel page branches on it. Nothing in the database stops one account from holding both a photographer row and a vendor row. The only barrier is the claim. | `src/lib/verticals.ts`, `0064` lines 206 to 216, 696 | The database becomes the source of truth (a registry with "one active profile per account"). The claim becomes a hint |
| 3 | **The category is chosen at registration, not after login.** The register form has a radio button per category and stamps it once into the token. | `AuthForm.tsx` lines 41, 100 | Register without a category; choose it on first dashboard visit |
| 4 | **A person cannot reuse their own phone number after a switch.** Both phone-number guards reject a number held by any other row, including the person's own archived profile. | `0064` lines 273, 304 | Compare by account, not by row |
| 5 | **The panel is not a shared shell with modules.** At least six panel files each contain `if (verticalOf(...) !== "photographer") return <Vendor...>`. That is two dashboards in one folder. | `dashboard`, `layout`, `portfolio`, `profile`, `reviews`, `services` pages on the branch | One shell, one section registry, one module per category |
| 6 | **The branch cannot be merged as it stands.** Migration numbers clash with `main`; four files conflict; admin work is uncommitted. | `git merge-tree`; worktree `c:/tmp/pp-mua` has 20 uncommitted paths | Commit, rebase, renumber, then review in full |

Answers in one line each:

- **Q1** Right principles, with two real differences: category belongs to the profile here, not the listing; and the taxonomy is in code, not data (section 4).
- **Q2** Yes, use a **registry with a lifecycle**, not a bare registry (section 6). It is the simplest design that supports category switching and later multiple profiles.
- **Q3** A **shared dashboard shell plus a section registry plus category modules** (section 8).
- **Q4** Hybrid relational; keep photographer tables; share the `vendor_*` set for other categories (section 9).
- **Q5** The foundation is sufficient if you fix five identifiers now. No payment tables now (section 11).
- **Q6** Seven concrete risks, mostly about claims, bypassed RLS and the phone rule (section 12).
- **Q7** Manageable to 10 to 15 categories; five specific bottlenecks to watch (section 13).

Indicative effort: **about 75 to 130 hours of my own active work** to launch Makeup and Hair on the new foundation, plus Mehendi and cross-category discovery. It excludes your review, access, content and waiting (section 15).

---

## 2. What was verified for this review

| Area | Result |
|---|---|
| `main` | `f8aed39`; clean except untracked report files |
| Makeup branch | `feat/mobile-makeup-artists` at `13fd1af`, three commits ahead of `main`'s merge base, worktree `c:/tmp/pp-mua` |
| Uncommitted | 20 paths in the worktree: admin vendor screens, import, `0070_vendor_admin.sql`, tests |
| Migrations | `main`: 0000 to 0063 and 0070 to 0072. Branch: 0064 to 0069 committed and a second `0070` uncommitted. Clash confirmed |
| Merge | `git merge-tree` reports conflicts in `src/proxy.ts`, `src/lib/query-variant.ts`, `src/db/schema/index.ts`, `src/app/photographer/(panel)/profile/page.tsx` |
| Local database | 30 public tables, history to 0072, 16 auth users (11 photographer, 4 customer, 1 admin) |
| Roles | One value in `app_metadata.role`; `is_customer_account()` and `is_photographer_account()` each test it |
| Role-dependent policies on `main` | `photographers_owner_insert_pending`, `service_reviews_reviewer_insert_own` (the two that test the single role) plus 27 policies that call `is_admin()` |
| Register | Rejects an email already registered under another role |
| Login | One portal per role (`/login` admin, `/photographer/login`, `/reviewer/login`) |
| App database login (local) | `DATABASE_URL` user is **`supabase_admin`**, a superuser, so every query bypasses RLS locally |
| Contact | `phone` and `whatsapp` are readable by the `anon` database role (column grants) and shown publicly; `contact_leads` records clicks |
| Payments, messaging, bookings | None exist |

---

## 3. Review of the earlier audit

| Earlier claim | Status now |
|---|---|
| Migration clash and merge conflicts | **Verified** |
| One email, one role | **Verified** |
| Branch limits an account to one vertical via `vendors_user_id_unique` and a claim | **Verified**; plus new finding that the claim is the *only* barrier (no database constraint) |
| Photographer panel and vendor panel are separate implementations | **Verified**; stronger than stated (page-level branching) |
| Phone number guard spans both tables | **Verified**; new consequence: it blocks the owner's own switch |
| Production at migration 0061, NO-GO, no backups | **Recorded**, not re-verified |
| Load test timed out above about 25 concurrent visitors | **Recorded** |
| "The application's database login is `postgres`" (my earlier reports) | **Corrected.** Locally it is `supabase_admin`. Production role unknown |
| "Keep category definitions in code until the third category, then database-defined" | **Retained**, with the gate moved to after Mehendi (section 9.4) |
| "`professional_profiles` registry with `UNIQUE (account_id, vertical)`" | **Changed.** It needs a lifecycle and an "at most one active profile" rule (section 6) |
| Registration remains category-aware | **Reversed.** Your decision is category selection after login |

---

## 4. Question 1: are we following the right marketplace architecture?

### 4.1 The principles mature marketplaces share [Recommendation: general knowledge, not verified]

| Principle | What it means for you |
|---|---|
| **One identity, two modes.** A buyer and a seller are the same account | Your decision C is right. Today's code is not there yet (A3) |
| **Category is data, not code.** Taxonomy nodes and their attributes are defined in a store, so a new category is an operations task | Today the category is a TypeScript constant (`VERTICALS`). Fine for four categories, wrong for fifteen |
| **Category-agnostic shared services.** Search, reviews, messaging, payments, moderation know nothing about categories | Reviews, leads and ranking exist twice (photographer and vendor), but the logic is shareable |
| **Category-specific schemas on the listing.** The listing carries its own validated attributes | You have this: typed attributes validated per category |
| **Transactions are a separate domain** that references buyer, seller and a snapshot of what was bought | Correct design for later. Do not pre-build |
| **Search is a separate read model**, not the transactional queries | You query transactional tables per category. Needs a read model when cross-category search starts |
| **Strict trust and safety layer** (moderation, audit, permissions) shared by all categories | You have moderation and an audit log; extend them |

### 4.2 Where your architecture agrees

- One database, one auth system, one admin, shared geography and CMS.
- Strong RLS and guard triggers, moderation lifecycle, ranking, cache tags per category.
- A typed adapter layer (`VerticalAdapter`) that keeps pages ignorant of tables.
- Additive, tested migrations.

### 4.3 Where it differs

| Difference | Meaning | Action |
|---|---|---|
| **Category belongs to the profile, not the listing** | On large marketplaces one seller offers items in many categories, so there is no "switch". Your product decision is closer to a service directory such as one where each professional has one trade. It is a valid choice, but it makes "switching" a rare, controlled event | Keep your rule, but store the category on the profile **and** keep services and packages scoped to a category (they already are, via `vertical_services`). Relaxing to several categories later then needs only a policy change |
| **Taxonomy in code** | New category = code change and deploy | Move definitions to data after the third vendor category (section 9.4) |
| **Two stacks** (photographer tables and `vendor_*`) | Mature platforms have one listing model with attributes; you have a historical exception | Accept for now; reassess after Mehendi (section 17.3) |
| **Search is the transactional query** | Fine now; not at 10 to 15 categories with text search | Add a search read model later (section 13) |
| **Per-page category branching in the panel** | Two dashboards in one folder | Section 8 |
| **Category in a token claim** | Authorisation depends on a value the token carries | Section 12 |

### 4.4 What should change

The six items in section 1. Nothing else about the principles needs revision.

---

## 5. Recommended target architecture

```mermaid
flowchart TB
  subgraph Clients
    VIS[Visitor and customer]
    VEN[Vendor]
    ADM[Admin]
  end
  subgraph Edge
    CF[Cloudflare cache]
  end
  subgraph App["One Next.js application"]
    PX[proxy.ts]
    subgraph Shared["Shared platform"]
      ID[Identity and active profile]
      SHELL[Dashboard shell and section registry]
      DISC[Discovery, SEO, adapters]
      REV[Reviews and ranking rules]
      LEAD[Contact analytics]
      MOD[Moderation, audit, switch approvals]
      MEDIA[Media and uploads]
    end
    subgraph Modules["Category modules"]
      PH[Photographer module - existing tables]
      GEN[Generic vendor module - vendor_* tables]
      CFG[Category configs: makeup, hair, mehendi]
    end
    subgraph Future["Future, not built now"]
      TX[Bookings, orders, payments]
      MSG[Messaging]
    end
  end
  subgraph Data
    PG[(One PostgreSQL: RLS)]
    R2[(R2)]
  end
  AUTH[Supabase Auth]
  VIS --> CF --> PX
  VEN --> PX
  ADM --> PX
  PX --> Shared
  SHELL --> PH
  SHELL --> GEN
  GEN --> CFG
  DISC --> PH
  DISC --> GEN
  Shared --> PG
  Modules --> PG
  MEDIA --> R2
  ID --> AUTH
  TX -.references.-> ID
  MSG -.references.-> ID
```

Retain, extend, refactor, replace:

| Component | Decision |
|---|---|
| Photographer tables, pages, ranking, SEO | **Retain**, untouched |
| `verticals`, `vertical_services`, `vendor_*` tables | **Retain and extend** (lifecycle, uniqueness) |
| `verticals.ts` config, `validateAttributes`, `attributeFacts` | **Retain** |
| `vertical-adapter.ts`, `photographer-adapter.ts`, `public-vendor.ts` | **Retain** |
| Vendor components `Vendor*`, `vendor-panel/*` | **Retain**, become the generic vendor module |
| Panel pages with `verticalOf` branching | **Refactor** into shell and section registry |
| Registration form with category radio | **Replace** (category after login) |
| `app_metadata.vertical` claim as the source of truth | **Replace** with database truth; keep claim as a hint |
| Phone-number guards | **Extend** (per account) |
| `vendor_admin_log` | **Extend** to a platform audit log |
| Separate login pages per role | **Refactor** to one login with area redirect (admin may stay separate) |
| Makeup migrations 0064 to 0070 | **Renumber**, then **review** |

---

## 6. Question 2: one login, one active category, controlled switching

### 6.1 Requirements restated

One vendor identity. One **active** category. Category chosen after login. Switching is requested, verified and approved. A switch must never delete or alter the previous category's profile, portfolio, reviews, leads or records. Later, several simultaneous categories must remain possible.

### 6.2 Options evaluated

| Option | How | Verdict |
|---|---|---|
| **A. Keep the branch model** | One `vendors` row per person; switching rewrites its `vertical` | **Rejected.** `vertical` is immutable by design; services and packages reference the old category's services; rewriting would corrupt or orphan history. Also cannot cover photographers (a different table) |
| **B. Claim only** | Active category in `app_metadata`; switching changes the claim | **Rejected.** No database invariant; stale tokens; no history of who held what |
| **C. Registry with lifecycle** | A table `professional_profiles`: one row per account per category, state `active` or `archived`, partial unique index permitting one active row per account | **Recommended** |
| **D. Account-level table only** | One row per account with `active_category` | Cannot represent the history of previous profiles or later multiple categories |

### 6.3 The recommended registry [Recommendation, New]

```
professional_profiles
  id            uuid PK        -- equals the existing photographers.id or vendors.id: no ids change
  account_id    uuid NOT NULL  -- auth.users.id
  vertical      text NOT NULL  -- FK verticals(key)
  lifecycle     text NOT NULL  -- 'active' | 'archived'
  activated_at, archived_at timestamptz
  UNIQUE (account_id, vertical)                       -- one profile per category, ever
  UNIQUE (account_id) WHERE lifecycle = 'active'      -- one active profile per account (v1 rule)
```

Dropping the second index later is the whole change needed to allow several simultaneous categories. That is the "do not make future expansion prohibitively difficult" requirement, met with one index.

```
category_switch_requests
  id, account_id, from_profile_id, to_vertical, status (requested|approved|rejected|cancelled|completed),
  reason, requested_at, decided_by, decided_at, decision_note
```

### 6.4 Account states and flow

```mermaid
stateDiagram-v2
  [*] --> Account: register (no category)
  Account --> VendorNoCategory: choose "I am a professional"
  VendorNoCategory --> Active: select category, profile created (pending approval)
  Active --> SwitchRequested: vendor requests a new category
  SwitchRequested --> Active: rejected or cancelled
  SwitchRequested --> ActiveNew: approved (old profile archived, new profile active)
  ActiveNew --> SwitchRequested: later request (rate-limited)
  Active --> Archived: vendor leaves or admin deactivates
```

```mermaid
sequenceDiagram
  participant V as Vendor
  participant A as App
  participant D as Database
  participant M as Admin
  V->>A: Request switch to category X
  A->>D: Insert switch request (checks: no open request, cooldown, no blocking item)
  M->>D: Review request and X-specific verification
  M->>A: Approve
  A->>D: One transaction: archive old profile, hide it publicly, create or reactivate profile in X as pending, log audit, mark request completed
  A->>V: Forced session refresh, dashboard shows category X setup
```

Rules inside the approval transaction:

1. The old profile row, its children and its R2 files are **not touched**, other than a public-visibility flag: photographers use the existing `status = 'inactive'`; vendors the same. The registry `lifecycle` records *why* it is hidden (switch versus admin deactivation).
2. Reviews and leads stay attached to the old profile (they are keyed by profile id). They are hidden publicly while archived and reappear on reactivation. Reviews never transfer to the new category.
3. The new profile always starts **pending** and goes through the normal approval, so a switch cannot bypass moderation.
4. Switching back reactivates the archived profile (an admin action, as today's `status` guard requires).
5. A cooldown (suggested 90 days) and "no open disputes or active bookings" check, ready for the future.
6. Slug reservation is automatic: the old row keeps its unique slug.

### 6.5 Database truth versus the claim [Recommendation]

Today every panel render asks "which vertical?" by reading the token. Change it to a single indexed query: `select vertical from professional_profiles where account_id = $1 and lifecycle = 'active'`. The claim can stay as a routing hint (so the proxy needs no query) but **never as the authorisation**. After a switch the server forces a session refresh so the hint is correct within the same request cycle. RLS policies check ownership of the active profile through a function in the database (`owns_active_profile(id)`).

### 6.6 Customer and vendor identity (decision C)

- Registration creates one account. "I am a professional" is a later step, not a different signup.
- The role claim stays (`admin`, `photographer` for any professional, `customer`) so existing sessions and the proxy keep working. Creating the first profile upgrades `customer` to `photographer` through a database function (the app must not hold the service key in production; the branch already uses definer functions to write auth data).
- A professional can review other professionals: change `is_customer_account()` to accept both roles, and add a rule that nobody reviews a profile they own.
- Remove the "already registered as another account" refusal in `register/route.ts`.

### 6.7 Advantages and disadvantages of the registry

| Advantages | Disadvantages |
|---|---|
| Real foreign key target for contact events now, bookings and orders later | One extra table and one extra insert per new profile |
| Enforces "one active category" in the database | Backfill and a two-step profile creation function needed |
| History and switch audit are natural | A registry row can drift from its extension row; needs a deferred constraint and a test |
| Reuses all existing ids; nothing moves | Does not fix the two-stack cost (that is a separate decision) |
| Multi-category later is a one-index change | |

**Alternative considered and not preferred:** skip the registry and add the "one active" rule through triggers across `photographers` and `vendors`. It works for two tables, fails as soon as a third kind exists, and gives no single id for future modules.

---

## 7. User journey: registration, login, category selection

1. **Register** (no category): email, password or Google. Account created, role `customer` by default.
2. **Log in** through the single login. Customers go to the site; people who chose "professional" go to the vendor area.
3. **Select category** on the first vendor visit (page lists active categories from `verticals`). One database function creates the registry row and the extension row (`photographers` or `vendors`), sets the role claim, and forces a refresh.
4. **Setup steps** for that category (existing five-step setup pattern).
5. **Approval** by an admin; public pages appear.
6. **Switch** later through the controlled request (section 6).

Existing photographers are unaffected: they get a registry row by backfill with `lifecycle = active` and their existing sessions continue.

---

## 8. Question 3: shared dashboard architecture

### 8.1 Recommendation: shared shell, section registry, category modules

| Option | Verdict |
|---|---|
| One common dashboard where each page branches on category | **What the branch does today.** Rejected: every new category edits every page |
| Separate dashboard implementations per category | Rejected: inconsistent UX; duplicated logic; breaks your "same layout and navigation" rule |
| **Shared shell, a registry mapping section to component per category, category modules for specifics** | **Recommended** |

```mermaid
flowchart LR
  SHELL[Panel shell: header, nav, profile status, logout] --> REG[Section registry]
  REG -->|dashboard| S1[Shared dashboard cards]
  REG -->|profile| S2[Shared profile basics + category slot]
  REG -->|services| S3[Service picker - category data]
  REG -->|packages| S4[Package form: common fields + category fields]
  REG -->|portfolio| S5[Portfolio manager - shared, category limits]
  REG -->|reviews| S6[Reviews - shared]
  REG -->|analytics| S7[Impressions and contact clicks - shared]
  REG -->|settings| S8[Account, switch category, deactivate]
  S2 -.slot.-> M1[Photographer: smartphones]
  S4 -.slot.-> M2[Makeup: duration, trial, techniques]
  S4 -.slot.-> M3[Hair: styles, length]
```

Sketch (no code written; for approval):

- A category definition lists its sections in order and optionally overrides a component: `sections: ["dashboard","profile","services","packages","portfolio","reviews","analytics","settings"]`.
- A resolver `panelFor(category)` returns the component for each section. Default is the generic vendor component; photographers override with their existing components.
- Page files become thin: one dynamic route per section calls the resolver. The six `if (verticalOf(...))` branches disappear.

### 8.2 What is shared and what is specific

| Shared (one implementation) | Category-specific (a slot or a module) |
|---|---|
| Shell, navigation, status banners, approval and deactivation states | Navigation labels if needed |
| Profile basics (name, about, photos, contact, location, social links) | Extra profile fields (photographer: smartphones; others: certifications) |
| Service selection mechanism | The list of services |
| Package form frame, prices, banner, validation framework | Attribute fields (`attributes` definitions) |
| Portfolio manager and upload | Limits, video rules, grouping |
| Reviews list and replies | None |
| Analytics (impressions, contact clicks) | None |
| Account settings, switch request | None |
| Bulk import frame | Column mapping per category |

**Reuse:** `PanelShell`, `PanelForm`, `ImageUpload`, `vendor-panel/*` components, the photographer panel components.
**Change:** page files and `layout.tsx` of the panel; `asPhotographer` and `asVendor` collapse into `asProfile()` which reads the active profile.
**Risk:** refactoring a live photographer panel. Mitigate with the existing browser tests (`test-portals-browser`, `test-vendor-panel`) run before and after, and by leaving photographer components unchanged and only re-routing to them.
**URL note:** vendors use `/photographer/...` today. A neutral `/vendor/...` path with redirects is better for non-photographers; do it with the shell refactor, not before.

---

## 9. Question 4: database architecture

### 9.1 Principles

1. One database. Shared **identity and registry**. **Common vendor tables** for provider-with-packages categories. **Photographer tables unchanged**. Category-specific data in typed JSONB plus validated definitions. Different workflows get their own tables.
2. No universal listing table. No EAV.
3. Additive migrations only.

### 9.2 Structure by area

| Area | Structure | Existing, extend or new |
|---|---|---|
| Account | `auth.users` | Existing |
| Registry | `professional_profiles`, `category_switch_requests` | **New** |
| Category and services | `verticals`, `vertical_services` (branch); photographer `services` stay | Existing (branch); extend `verticals` with display and onboarding fields |
| Photographer profile | `photographers` and children | Existing, unchanged |
| Other category profiles | `vendors`, `vendor_services`, `vendor_service_areas` | Branch; change uniqueness (one row per account per category) |
| Packages | `packages` (photographer) and `vendor_packages` with `attributes jsonb` | Existing |
| Portfolio | `portfolio_*` and `vendor_portfolio_images` | Existing |
| Reviews | `service_reviews`, `vendor_reviews` | Existing; both keep the profile id as owner |
| Contact analytics | `contact_leads`, `vendor_contact_leads`, impressions tables | Existing; add `profile_id` alias later via the registry id |
| Admin audit | `vendor_admin_log` | Extend to a platform-wide log |
| Future bookings, orders, payments | Not created | See section 11 |

### 9.3 Hair, makeup and mehendi

All three are provider-with-packages categories. Each needs: a `verticals` row, its `vertical_services` rows, a `VERTICALS` config entry (fields, SEO threshold, URL base) and thin route files. **No new tables.** Hair and makeup overlap heavily (the branch already has `hair_styling_included` on makeup packages); see [Product question] Q-A in section 17.4.

### 9.4 When category definitions move to the database

Gate: after Mehendi has launched with config only. At that point three vendor categories exist and the stable field types are known. Then add `category_definitions` and `category_fields` (definitions only; values stay in `attributes jsonb`). A new provider-with-packages category then needs no deploy. Photographers stay a coded special case. Categories with a different workflow (studios with hourly slots) remain developer work.

### 9.5 Why not Approach B

A universal vendor, service, package and portfolio structure would make photographer `packages` (reels, edited photos, delivery days, travel and costume extras), makeup (duration, trial, techniques), and a studio (hourly slots, address) share nullable columns, and it would force a rewrite of populated, indexed, RLS-protected photographer tables whose only benefit is tidiness. Rejected.

---

## 10. Category-specific module architecture

A category module is defined by **data plus an optional component bundle**:

| Part | Photographer | Makeup, Hair, Mehendi |
|---|---|---|
| Tables | Existing | `vendor_*` shared |
| Config | `VERTICALS.photographer` | `VERTICALS.<key>` |
| Attributes | Photographer package fields (columns) | `attributes` definitions |
| Panel sections | Existing components | Generic vendor components |
| Public pages | Existing | Shared vendor views with config |
| Import | Existing importer | `vendor-import.ts` per category mapping |
| SEO rules | `comboRule` | `comboRuleFor` with `indexThreshold` |
| Cache tags | `photographer:`, `state:` | prefixed (`makeup:`) |

Rule: a category module never imports another category's tables. Shared behaviour goes in shared functions (reviews, lead deduplication, upload limits, moderation transitions).

---

## 11. Question 5: future payment and escrow readiness

### 11.1 Assessment

Your foundation can support future bookings, orders, escrow, refunds, commissions and payouts **if** five identifiers are stable from now. None needs payment tables.

| Identifier | Why | State |
|---|---|---|
| **Account id** (`auth.users.id`) for both buyer and seller | Payer, payee, KYC, payouts | Exists |
| **Profile id** (registry id) | The seller of record; foreign key target for orders and bookings | **Create now** (registry) |
| **Category key** (`verticals.key`) | Commission rates, rules, reporting per category | Exists on the branch |
| **Package identity with its category** | What was bought. Orders will **snapshot** title, price and terms, so the two package tables do not need merging | Exists; document the rule |
| **Contact event with profile id, channel and visitor hash** | Attribution of future conversion | Exists in two tables; add the profile id consistently |

### 11.2 Two cheap things to keep in mind

- **Phone-number hiding.** `anon` can read `phone` and `whatsapp` through column grants, and cached pages contain them. Hiding later means revoking those grants and serving contact through a function. Prepare by routing all contact reads through one helper (check the current code; I did not audit every use). Do not change anything now.
- **Currency, country, time zone.** Existing prices are `numeric(10,2)` with INR assumed. New money tables should use integer minor units and a currency code. Adding a defaulted column to populated tables is cheap later, so do not do it now.

### 11.3 What not to do now

No `orders`, `payments`, `ledger`, `payouts` or messaging tables. The registry id and the five identifiers above are the only preparation that is cheap now and expensive later.

### 11.4 Readiness verdict

Sufficient, provided the registry exists, contact events carry the profile id and the app database role is reviewed before money flows (section 12, risk S3).

---

## 12. Question 6: security and data integrity

### 12.1 Risks in the proposed model and the current code

| ID | Risk | Evidence | Severity | Mitigation |
|---|---|---|---|---|
| S1 | **Authorisation by token claim.** Which tables a vendor may touch depends on `app_metadata.vertical` | `is_vendor_account()` reads `auth.users.raw_app_meta_data`; panel reads claim | High | Database truth via registry and `owns_active_profile()`; claim is a hint |
| S2 | **No database invariant for one active category.** Account could hold a photographer and a vendor row if the claim were mishandled (admin tools, imports, scripts) | No cross-table constraint | High | Partial unique index on the registry |
| S3 | **The app bypasses RLS.** Local `DATABASE_URL` is `supabase_admin`. Policies are tested through `withUser` (role switch) but any plain `db` call ignores them | `.env.local` user; `db` imported in several files | High before money; medium now | Review production role; avoid raw `db` in new code; definer functions for sensitive writes |
| S4 | **Stale session after a switch** acts on the wrong category until the token expires | Non-strict reads use claims | Medium | Force refresh in the switch action; resolve active profile from the database in `requireVendor` |
| S5 | **Phone guard blocks the owner's own switch**, tempting a bypass | `0064` lines 273, 304 | Medium | Compare account ids |
| S6 | **Cross-category access.** A vendor must not read or write another category's tables, or an archived profile's private data | Policies key off `user_id`, which is the same for archived rows | Medium | Policies write only to the active profile; archived rows read-only to the owner |
| S7 | **Review integrity across switches.** Reviews must not follow a vendor to a new category | N/A today | Medium | Reviews keyed by profile id; never transferred |
| S8 | **Self-review once professionals can be customers** | Review policy requires customer role | Medium | Reject when the reviewed profile belongs to the same account |
| S9 | **Admin power.** One admin role; switch approvals and category edits need an audit trail and, before payments, separate roles | Single `is_admin()` | Medium | Platform audit log; finer admin roles before finance work |
| S10 | **SECURITY DEFINER functions** (more are needed) | 29 exist; they set `search_path = ''` and revoke public execute | Low if followed | Same checklist; a test that lists definer functions with their grants |
| S11 | **Registry drift** | New | Low | Deferred constraint; nightly consistency check |

### 12.2 RLS design for the new objects

- `professional_profiles`: owner select own rows; admin all; no public read (public pages read extension tables as today); insert and update only through definer functions.
- `category_switch_requests`: owner insert and select own; admin all; updates by function.
- Existing child tables: replace "is the user the owner via `user_id`" with "owns the **active** profile" where writes are involved; reads of archived rows allowed to the owner only.
- Tests: extend `test-rls.mjs` and `test-vendor-db.mjs`: as anon, owner, other vendor, customer, admin, and for archived profiles.

### 12.3 Historical data preservation

- Never delete or update-in-place the old profile's children on a switch.
- The existing deletion paths (`cascade_photographer_deletion`, `admin_delete_photographer`) remain account-deletion tools only; the switch never calls them.
- R2 files stay referenced by retained rows, so the orphan sweeper (`scripts/r2-orphans.mjs`) will not remove them. Confirm that behaviour in a test before the first switch in production.

---

## 13. Question 7: scalability to 10 to 15 categories

The architecture remains manageable because category count does not multiply tables: all vendor categories share `vendor_*`; each added category adds rows and configuration. Likely pressure points:

| Area | Bottleneck | Evidence | Action |
|---|---|---|---|
| Queries | Per-category listing queries and two stacks | `public.ts` (about 920 lines) and `vendor-queries.ts` | Keep per category; add a read model only when cross-category search ships |
| Search | Free text is `ILIKE '%q%'` on several columns, uncached | `packageWhere` in `public.ts` | Trigram or full-text index on a search table when volume justifies |
| Filter options payload | Grows with cities times services | About 150 KB with one category locally (database sign-off) | Build per category, load on demand |
| Dashboard loading | Panel layout runs gate queries and admin badge queries on every request | `panelGate`, `getAdminBadges` | Cache per request; keep badge queries on pending rows only (already done for admin) |
| Ranking | Full recomputation of positions; vendor queue separate | `refresh_package_rank`, 0058, 0065 | Fine to thousands of packages; recompute per category as it grows |
| Media | Up to 50 portfolio images per profile | `MAX_PORTFOLIO_IMAGES` | R2 and the image optimizer are sized for this; watch optimizer cost |
| Caching | A change to master data flushes every public page (`PUBLIC_TAG`) | `cache-tags.ts` | Narrower tags per category (already namespaced); avoid global flush for category-only edits |
| SEO pages | Sitemap is one file; protocol limit is 50,000 URLs per file | `sitemap.ts` | Sitemap index per category |
| Analytics | `*_impressions` writes per view; tables grow without bound | `photographer_impressions`, `vendor_impressions` | Rollups and retention before millions of rows |
| Capacity | Pages timed out above about 25 concurrent uncached visitors (before 0059) [Recorded] | Database sign-off | Rerun the load test after the foundation phase |
| Connections | `max: 5` per instance behind the pooler | `db/index.ts` | Recheck with more writers |

No re-architecture is justified now.

---

## 14. Question: comparing the three approaches

| Criterion | A. Separate category systems | B. Universal marketplace | **C. Hybrid shared (recommended)** |
|---|---|---|---|
| Scalability | Cost grows per category | Good at the data layer, poor for specifics | Good |
| Maintainability | Poor: every fix repeated | Medium: one place, but generic and brittle | Good if shared services are really shared |
| Development complexity | Low per category, high overall | High up front | Medium |
| Database design | Strong integrity per category | Weak integrity (nullable columns, EAV) | Strong where it matters |
| Security | Isolated, but duplicated logic invites gaps | One policy set, easy to get subtly wrong | One policy pattern, per-category tables |
| Future payments | Orders must reference N unrelated tables | Easy single reference | Registry id gives one reference |
| Adding categories | Slow | Fast, but each lacks depth | Fast for provider-with-packages; developer work otherwise |
| Fit with existing code | It is what photographers plus makeup partly are today | Requires rewriting populated photographer tables | Matches the branch's direction |

**Recommendation: Approach C.** Your current codebase is C with an A-shaped photographer stack. That is acceptable. The honest cost is two code paths until section 17.3.

---

## 15. Revised implementation roadmap

### 15.1 Sequence

```mermaid
flowchart LR
  P1[1 Production verification and release] --> P2[2 Branch and migration cleanup, full review]
  P2 --> P3[3 Registry, identity, category truth]
  P3 --> P4[4 One login, category selection, controlled switching]
  P3 --> P5[5 Shared dashboard framework]
  P4 --> P6[6 Category modules]
  P5 --> P6
  P6 --> P7[7 Makeup launch]
  P7 --> P8[8 Hair launch]
  P8 --> P9[9 Mehendi, DB-defined categories gate]
  P9 --> P10[10 Cross-category discovery, SEO, analytics, monetisation]
  P10 --> P11[11 Transactions when justified]
```

I changed your suggested order in two ways: Hair is its own launch after Makeup (it is in your initial list); the dashboard framework (5) runs in parallel with login and switching (4) because both need the registry and neither needs the other.

### 15.2 Phase detail

| # | Phase | Dependencies | Main risks | Acceptance criteria | Hours (my work) |
|---|---|---|---|---|---|
| 1 | Production verification and release of `main` | PP.IN access, hosting decision, backup and restore proof | Unknown production state; wrong Supabase project | `projects list` shows PP.IN; backup restores; migrations 0062, 0063, 0070 to 0072 applied with identical row fingerprints; health check green | 4 to 8 |
| 2 | Commit makeup admin work; rebase; renumber 0064 to 0070 to 0073 upward; **full code and security review** of the branch | 1 (or in parallel) | Merge errors; hidden defects in 6,700 lines | Branch builds on `main`; lint, types, `test-photographer-untouched`, vendor suites green; written review findings fixed | 10 to 18 |
| 3 | Registry (`professional_profiles`, `category_switch_requests`), backfill with existing ids, active-profile function, phone rule per account, relaxed customer role, self-review block | 2 | Policy gaps; stale claims; photographer regression | Counts equal photographers plus vendors; fingerprints identical; RLS tests for every case in 12.2; old sessions work | 12 to 20 |
| 4 | One login; category-less registration; category selection; switch request and admin approval; archive and reactivate | 3 | Data loss on switch; abuse; SEO effect of archived pages | Switch rehearsal on a copy: old profile, reviews, portfolio and R2 files unchanged; new profile pending; cooldown enforced; audit entries written | 10 to 16 |
| 5 | Shared dashboard shell and section registry; remove per-page branching; `/vendor` paths with redirects | 3 | Breaking the live photographer panel | Photographer panel behaviour identical (browser tests before and after); makeup panel renders from the registry | 8 to 14 |
| 6 | Category modules and configs (photographer unchanged; generic vendor module; makeup, hair, mehendi configs); shared rule functions; attribute filters | 4, 5 | Drift between the two stacks | Each category's required fields, thresholds and services configured; parity checklist passes | 6 to 10 |
| 7 | **Makeup launch**: content, pilot cities, supply, index thresholds | 6 | Thin pages; moderation backlog | Threshold met in pilot cities; sitemap lists only eligible pages; load test rerun and target met | 6 to 12 |
| 8 | **Hair launch** | 7 | Overlap with Makeup | Config only, no new tables; edits needed recorded | 4 to 8 |
| 9 | **Mehendi launch**; decision gate for database-defined categories | 8 | Code edits beyond config | Launch with config only; decision recorded | 3 to 6 |
| 10 | Cross-category discovery (search read model if needed), per-category sitemaps, analytics rollups, monetisation (sponsored placement parity) | 9 | SEO regression; drift of the read model | Photographer page metadata unchanged by test; sitemap index valid | 10 to 18 |
| 11 | Transactions (bookings, then payments) | Commercial case, legal advice, provider | Compliance and fraud | Out of scope here | Not estimated |

**Hardening across phases (tests, load, security review):** 15 to 25 hours.

**Totals:** phases 1 to 8 about 60 to 106 hours; adding 9 and 10 about 73 to 130; adding hardening about 90 to 155. Low confidence for phases 1 and 7 (production unseen; supply side).

### 15.3 Complexity rating

| Phase | Complexity |
|---|---|
| 1 | Medium (access and unknowns) |
| 2 | Medium to high (review of a large branch) |
| 3 | **High** (identity and RLS) |
| 4 | Medium to high |
| 5 | Medium |
| 6 | Medium |
| 7 to 9 | Low to medium |
| 10 | Medium |
| 11 | High |

---

## 16. SEO and brand considerations

- Existing photographer URLs, canonicals, structured data, sitemap entries and redirects stay exactly as they are. Verify with the branch's `test-photographer-untouched.mjs` approach plus a before/after snapshot of metadata for a sample of pages.
- Each category keeps its own URL tree and index threshold.
- **Archived profiles:** today a non-approved photographer returns 404. A vendor who switches category leaves a dead URL. Decide a policy: keep 404, return 410, or redirect to the city listing. I recommend a redirect to the relevant listing for archived (switched) profiles, handled in the proxy next to the existing renamed-slug redirects.
- Site-wide copy and structured data currently describe "smartphone photographers" (`jsonld.ts`). Broaden carefully: change the organisation-level text, not the photographer profile markup.
- Do not index a category hub before its supply threshold.

---

## 17. Risks, trade-offs and open decisions

### 17.1 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Identity change breaks sessions or policies | High | Keep claim format, policy inventory, RLS tests, rehearse on a copy |
| Switch flow loses data | Severe | Never rewrite rows; fingerprints before and after; rehearsal |
| Branch defects found late | High | Full review at phase 2 |
| Thin pages from new categories | High | Thresholds; launch by city; supply gate |
| Panel refactor regresses photographers | High | Browser tests before and after; leave components untouched |
| Over-building payments | Medium | Nothing built until commercial case |
| Production state unknown | High | Phase 1 first |

### 17.2 Trade-offs accepted

- Two stacks (photographer and vendor) for now.
- Category in code until after Mehendi.
- One active category in version one, with a one-index path to more.

### 17.3 Photographer migration

Do not migrate photographers into `vendors`. Revisit after Mehendi, with measured cost of two stacks. The registry makes a later migration optional and incremental.

### 17.4 Product questions

| ID | Question | Why it matters | My leaning |
|---|---|---|---|
| Q-A | Many bridal artists offer makeup, hair and mehendi together. With one category at a time they must pick one. Should Makeup, Hair and Mehendi be one **Beauty** category with services, or stay separate? | Directly affects supply and switching frequency | Separate categories for SEO, but expect strong demand for "two categories at once"; the registry supports it by removing one index |
| Q-B | Switch cooldown and conditions | Abuse prevention | 90 days; none pending |
| Q-C | What happens to an archived profile's public page? | SEO | Redirect to listing |
| Q-D | Is a professional able to also use the site as a customer with the same login? | Confirmed yes; policy details | Yes, with self-review block |
| Q-E | Admin approval for the **new** category: full re-verification or lighter? | Operations load | Full for new categories; lighter when reactivating |
| Q-F | Hosting provider | Phase 1 | Needed |
| Q-G | Brand copy for non-photography categories | Trust and SEO | Decide before Makeup is public |
| Q-H | Does a vendor's reviews and rating show on a profile after reactivation? | Fairness | Yes |

---

## 18. Final verdict and what to approve

**Is the direction right? Yes.** One platform, one identity, one admin, shared dashboard framework, category modules, hybrid relational data, and a directory-first model with payments deferred is a sound, scalable architecture for your business and fits the code you have.

**What exactly must change** (these six are conditions of approval):

1. **Registry with lifecycle**: one profile per account per category, one active at a time, history preserved. Replaces the branch's "one vendor row per person, immutable category".
2. **Database is the source of truth for the active category**; the token claim is only a hint.
3. **Registration has no category**; the category is chosen after login, and switching is a request approved by an admin.
4. **Phone and identity rules work per account**, so a switch never self-blocks.
5. **Dashboard = one shell, one section registry, category modules**; remove the per-page branching.
6. **Do not merge the makeup branch** until it is committed, rebased, renumbered and fully reviewed.

**What to approve before implementation begins**

- Section 6: the registry, lifecycle, switch request and approval transaction.
- Section 8: the shell and section registry approach.
- Section 15: the phase order and acceptance criteria, starting with production verification.
- Section 17.4: answers to Q-A, Q-B, Q-C, Q-E, Q-F and Q-G.
- The "do not do now" list: no universal tables, no photographer migration, no payment or messaging tables, no database-defined categories before Mehendi.

**What should not be touched:** photographer tables, ids and URLs, their ranking and SEO rules, existing RLS policies except the two that test the single role and the phone guards, and R2 files.

I recommend approving the plan above, then starting with phase 1 and phase 2 only. Phases 3 onward should begin after the branch review, because that review may change effort and ordering.
