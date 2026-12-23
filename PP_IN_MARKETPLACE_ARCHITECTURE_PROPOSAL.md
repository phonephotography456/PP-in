# PhonePhotography.in: multi-category professional marketplace, architecture proposal

Date: 2026-12-23. Architecture assessment only. No code, schema, data, branch, commit, push or deployment was touched. This report builds on `PP_IN_MULTI_CATEGORY_ARCHITECTURE_ASSESSMENT.md` and supersedes it where the two differ (section 3.4 lists what changed).

**Labels**

- **[Fact]** checked in source, git or the local database on 2026-12-23.
- **[Record]** from project documents or notes; not re-verified.
- **[Observation]** architectural judgement.
- **[Proposal]** future design, not built.
- **[Assumption]** needs your confirmation.
- **[Decision]** unresolved; needs an owner decision (section 25).

**Limits**

- Production was not inspected: the Supabase CLI on this machine is logged into another account. Local and production are **not** assumed to match. Production statements are [Record].
- Database facts are from the local catalog.
- The feature branch was reviewed for structure, not line by line.
- No tests, builds or load runs were done.
- Payment-provider, legal and tax statements are [Assumption] and were not researched.

---

## 1. Executive summary

**The current platform is a good base for a multi-category marketplace, but today it is a directory, not a marketplace.** There is no enquiry record, messaging, booking, order or payment. Customers phone or WhatsApp the professional directly, and that is the only conversion event. [Fact]

Seven conclusions:

1. **Keep the stack and the photographer module.** Next.js monolith, Supabase Postgres with RLS, R2 media, tag-based caching, SEO rules, CMS and ranking all carry over. No microservices.
2. **Fix identity first.** Today one email is one role, and the Makeup branch makes one account one category. Your requirement of one account with several professional profiles needs a small identity layer **before** Makeup launches. This is the most important change in the plan.
3. **Add a thin professional registry, not a universal listings table.** One table gives every profile, in every category, a single id that enquiries, conversations, bookings and orders can reference with real foreign keys. Existing photographer ids are reused; no photographer row moves.
4. **Hybrid relational model, no EAV.** Photographers keep their tables. Other categories share the `vendor_*` set on the Makeup branch. Category-specific fields are typed JSONB on the package or profile, validated by a definition. Genuinely different content (studios with hourly slots, courses with batches) gets its own tables.
5. **"Add a category without rebuilding the app" is achievable only for one class of category.** For "provider with packages" categories (Makeup, Mehendi, editors, stylists, assistants) it becomes a data change once category definitions move from code to the database, which I recommend **after the third category**, not before. Categories with different workflows (studios, videographers with milestones) always need developer work. I do not want to promise otherwise.
6. **Fiverr is the wrong model for most of this.** Fiverr sells digital deliverables ordered online. Makeup, mehendi, photography and studios are local, dated, in-person services. The nearest models are service marketplaces with bookings, deposits and cancellation rules. Orders here are bookings. This changes the design of Phases 6 and 7.
7. **Payments only make sense if the business gives up open phone numbers.** Today the site reveals a number and the customer leaves. Any commission or escrow model is trivially bypassed. This is a business decision, not a technical one ([Decision] D1), and it determines whether Phase 7 is worth building.

**Recommended sequence** (changes yours slightly, reasons in section 22):

| Phase | What |
|---|---|
| 0 | Release the photographer platform; rebase and renumber the Makeup branch |
| 1 to 3 | One **foundation** stream, built only as far as Makeup needs: registry, identity, shared review/lead/media services |
| 4 | Makeup launch in pilot cities |
| 5 | Mehendi, deliberately config-only, as the test of reuse. Then decide on DB-defined categories |
| 6 | Enquiries, messaging, availability, bookings **without** online payment |
| 7 | Orders and payments, only if D1 is decided in favour |
| 8 | More categories, one at a time, each behind a supply gate |

Indicative total of my own active working time: roughly 150 to 290 hours (about 20 to 30 days for phases 0 to 5 and 6; phase 7 is the largest and least certain). Detail in section 24.

---

## 2. What I verified for this report

| Check | Result [Fact] |
|---|---|
| `main` | `f8aed39 "43"`; working tree clean except the earlier report file |
| Branches | `main`, `feat/mobile-makeup-artists` (`13fd1af`), `phase-11-launch-prep`, `Test-and-Push` |
| Makeup worktree `c:/tmp/pp-mua` | 3 commits ahead (phases 1 to 4); 20 uncommitted paths (admin vendors, import, migration 0070) |
| Migration numbering | `main`: 0000 to 0063, 0070, 0071, 0072. Branch: 0064 to 0069 committed, `0070_vendor_admin.sql` uncommitted. **Clash** (see 3.2) |
| Local database | 30 public tables, history to 0072, 16 auth users (11 photographer, 4 customer, 1 admin) |
| Role model | One role per account in `app_metadata.role`. `is_customer_account()` and `is_photographer_account()` each test that single value |
| Register route | Refuses an email already registered under a different role ("already registered as ... Use a different email.") |
| Portals | `/api/auth/login` admits only the portal's own role; separate photographer, reviewer and admin logins |
| Messaging, orders, payments | **Nothing exists.** No such tables, routes or dependencies; only `contact_messages` (site contact form) and `contact_leads` (click records) |
| Currency and region | `₹` and `INR` hard-coded (`src/lib/format.ts`, `jsonld.ts`); `en_IN` locale; 10-digit phone logic in database triggers and import; `states` and `cities` have no country column; photographer minimum price 1499 enforced in the database |
| Application database login | `postgres`, which bypasses RLS locally. Protection depends on code using `withAnon` and `withUser` |

---

## 3. Existing architecture assessment

### 3.1 What is strong and should be kept

| Asset | Evidence | Why it matters for a marketplace |
|---|---|---|
| RLS plus guard triggers | 49 functions, 29 `SECURITY DEFINER`; policies per table | Authorisation lives in the database, so new features inherit it |
| Moderation lifecycle | `status` enums, admin approval, pending to published for packages and images | Reusable for every category and for profile moderation |
| Review system | One live review per reviewer and target; replies; ranking signal | Reusable pattern; needs a link to completed bookings later |
| Ranking engine | Stored positions; ordered signals; sponsored slots; queue | New signal is one row (`docs/RANKING_ENGINE.md`) |
| Cache and invalidation | Narrow tags, plan collected in the transaction, flushed after commit | Already namespaced per vertical on the branch |
| SEO machinery | `seo.ts`, `comboRule`, sitemap rules, variant URLs, redirects for renamed slugs | Well-developed; parameterised by `indexThreshold` on the branch |
| Geography | `states`, `cities`, `areas` | Shared by all categories |
| CMS | Landing pages, blog, page details | Reusable; branch adds `vertical` to landing pages |
| Admin patterns | `asAdmin`, audit log (branch), invalidation | Extend, do not replace |
| Media | R2 plus sharp re-encoding plus upload limits | Reusable |

### 3.2 What blocks the marketplace goal

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| A1 | Critical | Makeup migrations cannot be applied on top of `main` as numbered | Two `0070` files; 0064 to 0069 sort before 0070 to 0072 already on `main`; conflicts in `proxy.ts`, `query-variant.ts`, `db/schema/index.ts`, photographer profile page |
| A2 | Critical | Production state and recovery unproven | Verdict NO-GO in `PP_IN_CURRENT_PROJECT_STATUS.md`; notes say production at 0061, no platform backups on 2026-12-15 [Record] |
| A3 | High | One email, one role | `register/route.ts` rejects a second role; login portals admit one role; role is stamped once by `assign_default_role` |
| A4 | High | One account, one category on the branch | `vendors_user_id_unique`; `app_metadata.vertical` stamped once; phone-number guard rejects any number used in another vertical |
| A5 | High | A professional cannot also be a customer | Review policy requires `is_customer_account()`, which tests `role = 'customer'` |
| A6 | High | No identity that spans categories | `photographers.id` and `vendors.id` are unrelated; a future enquiry or order would need a polymorphic reference without foreign-key integrity |
| A7 | High | Two parallel stacks | Profiles, packages, portfolio, reviews, leads, impressions, ranking, uploads, panel, admin and import exist twice (photographer and vendor) |
| A8 | High | No cross-category search | Queries and `ListFilters` are per stack; no shared index |
| A9 | High | Contact model defeats commission | Phone and WhatsApp are revealed; `contact_leads` records clicks only |
| A10 | Medium | Application bypasses RLS | `postgres` role; direct `db` import in several files. Acceptable for a directory, not for money |
| A11 | Medium | India hard-coded | Currency, locale, phone parsing, price floor, geography without country |
| A12 | Medium | Category-specific data cannot be filtered | `vendor_packages.attributes` is displayed, not indexed or filterable |
| A13 | Medium | Capacity unproven | Load test timed out above about 25 concurrent uncached visitors, run before migration 0059 [Record] |
| A14 | Low | Naming trap | `photographers.category` means quality tier; use "category" only for business categories in new work |

### 3.3 What the Makeup branch gives you [Fact]

| Piece | Reuse verdict |
|---|---|
| `verticals`, `vertical_services` tables | **Keep.** They are the category and service registry |
| `vendors`, `vendor_services`, `vendor_service_areas`, `vendor_packages`, `vendor_portfolio_images`, `vendor_reviews`, `vendor_impressions`, `vendor_contact_leads`, `vendor_package_rank` | **Keep** as the shared stack for all non-photographer "provider with packages" categories, with the identity fix |
| `src/lib/verticals.ts` (config, attribute fields, SEO thresholds, `comboRuleFor`, `validateAttributes`, `attributeFacts`) | **Keep.** Best part of the branch |
| `src/lib/vertical-adapter.ts` (typed contract) | **Keep** as the read-side contract; extend |
| `photographer-adapter.ts` (wraps existing reads) | **Keep.** This is how photographers join without a rewrite |
| Vendor panel, signup, import, admin screens | Keep, but re-do the identity parts (A3, A4) |
| `vendor_admin_log` (append-only audit) | **Keep and generalise** into the platform audit log |
| Vendor ranking (queue and worker) | Keep; no sponsored placement yet (parity gap) |
| `docs/VERTICALS.md` "add a vertical" checklist | Keep; becomes the Tier 1 playbook |

Not reusable as is: the one-account-one-vertical assumptions (A4), the migration numbers (A1), the `role = photographer` meaning "any provider" without a capability model (section 8).

### 3.4 What changed since my previous report

- The brief now includes messaging, bookings, orders, payments and international use, so the conclusion "keep `vendor_*` and defer a businesses table" is extended: a **registry** table is needed as soon as enquiries exist (section 7).
- Earlier I said keep category definitions in code. I now recommend code until the third category, then database-defined definitions for Tier 1 categories (section 9).
- Phase order is slightly changed (section 22).

---

## 4. Recommended target architecture

### 4.1 Principles

1. **Modular monolith.** One deployable, one database, strict module boundaries. Reason: one team, small data (11 photographers and 78 packages locally), transactions and RLS carry integrity. Extract a service only for a proven reason (payments webhooks workers, search) and not before.
2. **Registry plus extensions, not one universal table.** Common identity in one place; category specifics in typed extension tables.
3. **Typed definitions, no EAV.** Field definitions are data (later) or code (now); field **values** stay on the owning row as validated JSONB. Promote a field to a real column when it needs filtering at scale.
4. **Adapters over duplicates.** Pages talk to `VerticalAdapter`. Shared behaviour (review rules, lead dedup, upload limits, moderation transitions) is written once as functions both stacks call.
5. **Additive migrations only.** Existing rows, ids and URLs never change.
6. **Transactions are a separate module** with its own tables, its own tests and a stricter security model (section 14).
7. **Build as far as the next launch needs.** Everything beyond is designed, not built.

### 4.2 Is the photographer module migrated into `vendors`?

**No, not now.** Recommendation R3. Photographers are the only revenue-relevant and indexed asset. A migration touches triggers, RLS, ranking, URLs and the bulk importer, and changes no customer-visible behaviour. The registry (section 7) makes later migration possible and removes the pressure to do it. Re-decide at Phase 8 using defect counts and effort data from two stacks.

### 4.3 High-level system architecture

```mermaid
flowchart TB
  subgraph Clients
    V[Visitor / Customer]
    P[Professional]
    A[Admin]
  end
  subgraph Edge
    CF[Cloudflare CDN and cache rules]
  end
  subgraph App["Next.js application (modular monolith)"]
    PX[proxy.ts: routing, 404, redirects, role gate]
    subgraph Public
      DISC[Discovery and SEO pages]
    end
    subgraph Portals
      CUST[Customer area]
      PRO[Professional area]
      ADM[Admin area]
    end
    subgraph Modules
      IDM[Identity and capabilities]
      CAT[Category registry and adapters]
      PROF[Profiles, services, packages, portfolio]
      REV[Reviews]
      ENQ[Enquiries, messaging, bookings]
      ORD[Orders, payments, ledger]
      MOD[Moderation and audit]
      NOTIF[Notifications]
    end
    API[Route handlers: uploads, webhooks, health]
  end
  subgraph Data
    PG[(Postgres: RLS, triggers, pg_cron)]
    R2[(Cloudflare R2)]
  end
  subgraph External
    AUTH[Supabase Auth]
    MAIL[SendPulse SMTP]
    PAY[Payment provider]
    WA[WhatsApp / SMS provider]
    SENTRY[Sentry]
  end
  V --> CF --> PX
  P --> PX
  A --> PX
  PX --> DISC
  PX --> CUST
  PX --> PRO
  PX --> ADM
  DISC --> CAT
  CUST --> ENQ
  PRO --> PROF
  ADM --> MOD
  Modules --> PG
  PROF --> R2
  IDM --> AUTH
  NOTIF --> MAIL
  NOTIF --> WA
  ORD --> PAY
  PAY -->|signed webhook| API
  API --> ORD
  App --> SENTRY
```

Boxes in `ENQ`, `ORD`, `NOTIF` (beyond e-mail), `PAY` and `WA` do not exist yet.

---

## 5. Frontend architecture

### 5.1 Structure [Proposal]

```
src/app/
  (site)/
    phone-photographers/...            unchanged
    <vertical base path>/...           per category, thin files calling shared views
  account/                              NEW unified account area (customer + professional switcher)
    enquiries/ messages/ bookings/ orders/ payments/ profile/
  pro/                                  NEW (or reuse /photographer/*): per-profile panel
    [profileId]/ services/ packages/ portfolio/ availability/ enquiries/ orders/ earnings/ reviews/ analytics/
  admin/
    categories/ professionals/ moderation/ disputes/ marketplace/   extend existing screens
src/components/
  (shared primitives as today)
  listing/ profile/ panel/ messaging/ booking/        shared by all categories
src/lib/
  categories/  verticals.ts, vertical-adapter.ts, adapters/
  identity/    capabilities.ts, profiles-of-user.ts
  marketplace/ enquiries.ts, bookings.ts, orders.ts, ledger.ts
```

### 5.2 Decisions

| Topic | Decision | Reason |
|---|---|---|
| Route per category | Explicit folder per base path while there are few categories | Collides least with `/[slug]` landing pages; full SEO control |
| Registry-driven route family | Introduce after the third category | One lookup in `proxy.ts` replaces edits to `RESERVED_SLUGS`, matcher and `variantOf` (today a manual list, M3 in the previous report) |
| Cards, profile pages | Shared components driven by `VendorCard`, `ServiceOffer` shapes; extra facts as label/value pairs | Photographer-specific components stay for photographers |
| Panel | One panel shell, profile switcher at top; per-category panels rendered from the definition | Avoids a panel per category |
| Customer area | Unified `/account` for all signed-in people; professionals see an extra "Professional" section | Satisfies the single-account requirement |
| Rendering | Public pages cached and tag-invalidated as today; account, messaging, orders always private and uncached | Existing `PRIVATE_SOURCES` mechanism covers it |
| Responsiveness and style | Keep the black, white, red palette, sharp corners and right drawer | Existing owner rules [Record] |

**Reuse:** all shared primitives listed in the previous report; `PanelShell`, `PanelForm`, `AdminForm`, `ImageUpload`.
**Change:** the panels are not yet profile-aware (`asPhotographer` returns the single profile of the user).
**Risk:** parallel `Vendor*` components diverge from photographer components over time. Mitigation: shared card and profile layouts, a parity checklist in the PR template.

---

## 6. Backend and service architecture

### 6.1 Modules

| Module | Responsibility | Reuse | New work |
|---|---|---|---|
| Identity | Account, capabilities, profile ownership, role claim | `lib/auth.ts`, `requireRole`, `withUser` | `profilesOf(user)`, switcher, role upgrade function |
| Category registry | Categories, services, field definitions, thresholds | `verticals`, `vertical_services`, `verticals.ts` | Registry in DB (later) |
| Profile and catalogue | Profile, services, areas, packages, add-ons, portfolio | `vendor_*`, photographer tables | Add-ons, deliverables for vendors |
| Reviews | Submit, moderate, reply | `service_reviews`, `vendor_reviews` | Shared rule functions; link to completed booking later |
| Discovery | Listing, search, ranking, coverage | adapters, ranking engine | `search_documents` (Phase 3 or 6) |
| Enquiries and messaging | Request, quotation, conversation | none | Phase 6 |
| Bookings | Availability, holds, confirmations | none | Phase 6 |
| Orders and payments | Order, payment, refund, ledger, payout | none | Phase 7 |
| Moderation and audit | Approvals, reports, audit log | `vendor_admin_log`, status guards | Generalise log |
| Notifications | E-mail, WhatsApp, SMS, in-app | SendPulse SMTP | Outbox table, templates |
| Media | Upload, re-encode, delete | `image.ts`, `r2.ts`, upload routes | One upload route, profile-id aware |

### 6.2 Rules for the code

- Module code does not import another module's tables; it calls the module's functions. Enforce with a lint rule on import paths when modules exist.
- Request-path queries use `withAnon` or `withUser`. A direct `db` use needs a comment. Money paths use neither raw `db` nor the `postgres` role (section 14).
- Shared behaviour is a function in `src/lib/marketplace/*`, called by both stacks. Do not copy-paste the photographer action into a vendor action again.
- Large central files (`admin/actions.ts`, `lib/public.ts`, `lib/admin-data.ts`) are split **only** when a phase must edit them.

### 6.3 Reuse and change

**Reuse:** `Invalidation`, `userLimit`, `sameOrigin`, upload pipeline, dedup-key pattern from leads.
**Change:** the photographer upload route trusts the role claim and then fails on profile lookup; for multi-profile it must resolve the profile id explicitly and check ownership.
**Risk:** duplicated authorisation logic between RLS and the application; mitigate with one ownership function used by both.

---

## 7. Database architecture and ER diagram

### 7.1 Reuse, extend, introduce later

| Structure | Status | Action |
|---|---|---|
| `auth.users` | Exists | Reuse as the account |
| `photographers` and its children | Exists | Keep; no moves |
| `vendors`, `vendor_*`, `verticals`, `vertical_services` | On branch | Keep; change uniqueness (A4) |
| `states`, `cities`, `areas` | Exists | Keep; add country later |
| `service_reviews`, `vendor_reviews` | Exists | Keep; later add optional `booking_id` |
| `contact_leads`, `vendor_contact_leads` | Exists | Keep; later superseded by enquiries for conversion tracking |
| `vendor_admin_log` | On branch | Generalise to `audit_log` |
| **`professional_profiles`** | **New, Phase 1/2** | Registry |
| `enquiries`, `proposals`, `conversations`, `messages` | New, Phase 6 | Introduce when enquiries are built |
| `availability_rules`, `availability_blocks`, `bookings` | New, Phase 6 | Introduce when bookings are built |
| `orders`, `order_items`, `payments`, `payment_events`, `refunds`, `ledger_entries`, `payouts`, `disputes` | New, Phase 7 | Introduce only if D1 chosen |
| `notifications_outbox` | New, Phase 6 | Introduce with the first non-e-mail channel |
| `countries`, `currencies` | New | Introduce with the second country |

**Do not create:** `listings`, `listing_categories`, `category_attributes`, `attribute_options`, `listing_attribute_values` (EAV), `businesses`, a global `services` merge table. Reasons in 7.4.

### 7.2 The professional registry

```
professional_profiles
  id            uuid PK            -- equals photographers.id or vendors.id; no new ids for existing rows
  account_id    uuid NOT NULL      -- auth.users.id
  vertical      text NOT NULL FK verticals(key)
  created_at    timestamptz
  UNIQUE (account_id, vertical)    -- one profile per category per person
```

How it works:

1. Backfill: one row per existing photographer (`vertical = 'photographer'`, `id = photographers.id`) and per vendor. Existing ids are kept, so nothing that stores a photographer id changes.
2. Add a foreign key from `photographers.id` and `vendors.id` to the registry. New photographer or vendor rows insert the registry row first (trigger or one function).
3. Enquiries, conversations, bookings and orders reference `professional_profiles(id)`. Real foreign keys, one join target.
4. Status, slug, name and city stay on the extension tables. A denormalised `search_documents` (7.5) handles cross-category reads.

Why not put common columns in the registry: it would force moving columns off `photographers`, touching every photographer query and trigger.

**Risks:** two inserts per new profile (use one function and a test); a registry row without an extension row (add a deferred constraint check). **Reuse:** all existing tables unchanged.

### 7.3 Target ER diagram

Phase tags in comments: P2 identity, P6 enquiries and bookings, P7 payments.

```mermaid
erDiagram
  auth_users ||--o{ professional_profiles : "owns (P2)"
  verticals ||--o{ professional_profiles : classifies
  verticals ||--o{ vertical_services : has
  professional_profiles ||--o| photographers : "extension"
  professional_profiles ||--o| vendors : "extension"
  photographers ||--o{ packages : sells
  photographers ||--o{ service_reviews : receives
  vendors ||--o{ vendor_services : offers
  vertical_services ||--o{ vendor_services : offered_as
  vendors ||--o{ vendor_service_areas : serves
  cities ||--o{ vendor_service_areas : covered
  vendors ||--o{ vendor_packages : sells
  vendor_packages ||--o{ vendor_package_addons : "add-ons (P3)"
  vendors ||--o{ vendor_portfolio_images : shows
  vendors ||--o{ vendor_reviews : receives
  auth_users ||--o{ enquiries : "sends (P6)"
  enquiries }o--o{ professional_profiles : "addressed to"
  enquiries ||--o{ proposals : "answered by (P6)"
  enquiries ||--o| conversations : opens
  conversations ||--o{ messages : holds
  professional_profiles ||--o{ availability_rules : sets
  professional_profiles ||--o{ bookings : "is booked (P6)"
  auth_users ||--o{ bookings : books
  proposals ||--o| bookings : "accepted into"
  bookings ||--o| orders : "paid by (P7)"
  orders ||--o{ order_items : contains
  orders ||--o{ payments : "settled by"
  payments ||--o{ payment_events : "logged by"
  payments ||--o{ refunds : "refunded by"
  orders ||--o{ ledger_entries : records
  professional_profiles ||--o{ payouts : "paid out"
  orders ||--o{ disputes : "may raise"
  bookings ||--o{ vendor_reviews : "unlocks (later)"
  auth_users ||--o{ audit_log : "acts in"
```

### 7.4 Why not the alternatives

| Alternative | Why not |
|---|---|
| One `listings` table for everything | Forces unrelated shapes into one row; most columns null; weakens constraints; cannot index category fields well |
| EAV (`category_attributes`, `attribute_values`) | Poor query performance for filters, no type or foreign-key integrity, hard to review and test; you asked to avoid it |
| `businesses` table | No requirement yet needs several logins per business, shared billing or one public brand page. Add when one does |
| Separate DB per category | No benefit; breaks shared accounts, reviews and search |
| Migrate photographers into `vendors` | See 4.2 |

### 7.5 Cross-category search table (when needed)

`search_documents(profile_id PK/FK registry, vertical, status, name, slug, city_id, state_id, country, service_ids int[], min_price_minor, currency, rating_avg, rating_count, rank_position, tsv tsvector, updated_at)`. Maintained by a queue like the ranking queue. Introduce in Phase 3 only if cross-category search ships before Phase 6; otherwise Phase 6. Index: GIN on `tsv`, GIN on `service_ids`, btree on `(vertical, status, city_id, rank_position)`.

### 7.6 Money and time conventions (new tables only)

- Amounts as integer **minor units** plus ISO 4217 `currency`. Existing `numeric(10,2)` price columns are not changed.
- All times `timestamptz`; professionals store an IANA time zone; booking dates are shown in the venue time zone.
- Enumerated statuses as `text` with `CHECK` (easier to evolve than Postgres enums, which are painful to alter).
- Money tables are append-only where possible (`payment_events`, `ledger_entries`).

---

## 8. Account and professional identity model

### 8.1 Requirement and current gap

You need one person, one login, several professional profiles, plus the ability to hire as a customer. Today A3, A4 and A5 forbid all three.

### 8.2 Design [Proposal]

| Concept | Representation |
|---|---|
| Person | `auth.users` row (unchanged) |
| Customer capability | Every authenticated person; no separate flag needed |
| Professional capability | At least one row in `professional_profiles` for the account |
| Professional profile | `professional_profiles` registry row plus its extension row |
| Admin | `app_metadata.role = 'admin'` (unchanged) |
| Coarse area gating | `app_metadata.role` kept as is for sessions and `proxy.ts` (`admin`, `photographer`, `customer`); `photographer` now means "has at least one professional profile" |
| Active profile | Chosen in the panel; stored in a cookie or URL segment, **always re-checked against ownership** on the server |

Changes required:

1. **Registration:** same email creates one account. Register as customer or professional; a customer may later add a profile. Remove the "already registered as another account" refusal.
2. **Role upgrade:** a `SECURITY DEFINER` function sets `app_metadata.role = 'photographer'` when a customer creates the first profile (the app does not hold the service-role key in production by design; the Makeup branch already uses a definer function to write auth data). The session needs a token refresh afterwards.
3. **Customer actions for professionals:** `is_customer_account()` becomes "authenticated account with role customer **or** photographer". Add a rule that a reviewer cannot review a profile they own (compare `reviewer_user_id` with the profile's `account_id`).
4. **Unified login:** one login page; after login send the person to the area their role allows, with a switch link to the other. Keep the existing portal URLs working as redirects.
5. **Multi-profile ownership helper:** `profilesOf(userId)` in code and `owns_profile(profile_id)` in SQL, used by every policy and action. Replace `asPhotographer` (single profile) with `asProfile(profileId)`.
6. **Phone numbers:** the unique-number rule is per **person**, not per profile: reject a number only when it belongs to a different `account_id`.
7. **Admin acting as a professional:** keep the existing "act as" cookie pattern, now keyed by profile id.

**Reuse:** `requireRole`, `getUser`, `withUser`, the definer-function pattern, the admin act-as cookie.
**Risks:** (a) role claim stale after upgrade, handled by forced refresh; (b) policies that test the single role value are many; list them from `pg_policies` and test each; (c) existing sessions keep working because the claim format does not change.

### 8.3 Verification

Photographers' existing sessions carry `role = photographer` and no vertical claim. They remain valid. The `vertical` claim written by the Makeup branch should be dropped in favour of ownership rows (a user can hold several).

---

## 9. Category and service taxonomy model

### 9.1 Levels

```
Category (vertical)            Photographers, Makeup Artists, Mehendi Artists ...
  Service                      Bridal Makeup, Pre-wedding, Party ...           (vertical_services)
    Package                    Basic / Standard / Premium, with attributes      (vendor_packages.attributes)
      Add-on (optional)        Extra person, trial session, travel               (Phase 3)
Collections (cross-category)   "Wedding", "Pre-wedding", "Festival"              (landing pages / tags, discovery only)
```

Specialisation (for example "airbrush", "traditional") is a **package attribute or tag**, not a service, as the branch already decided for makeup techniques.

### 9.2 Three classes of category

| Class | Examples | What a new one costs | Rebuild needed |
|---|---|---|---|
| **Tier 1: provider with packages** | Makeup, Mehendi, editors and retouchers, stylists, assistants, models | Data rows plus field definitions; later no code | Today: yes, a small code change. After DB-defined definitions: **no** |
| **Tier 2: different content or workflow** | Studios (hourly slots, address, amenities), videographers (milestones, large deliverables), wedding professional bundles | New tables or workflow, developer work | Yes |
| **Tier 3: not a service** | Courses, jobs, events, equipment | Separate product modules | Yes; not part of this marketplace core |

### 9.3 When to move definitions from code to the database

Today `VERTICALS` in `verticals.ts` holds URL base, labels, thresholds, price floor and package fields. Plan:

1. **Now to Mehendi:** keep it in code. Two categories are not enough to know which field types are stable (rule of three).
2. **After Mehendi:** move Tier 1 definitions to tables:
   - `category_definitions` (key, labels, base path, `index_threshold`, `min_price_minor`, currency default, `jsonld_type`, status)
   - `category_fields` (category, key, label, type in `int|bool|text|tags|enum`, validation JSON, `filterable`, `required`, sort order)
   Values stay in typed JSONB on `vendor_packages.attributes` (and, if needed, profile attributes). This is a definition table, not EAV: no row per value.
3. The registry-driven route family (section 15) reads `category_definitions`, so a new Tier 1 category is created in the admin without a deploy.
4. Each definition change is versioned in the audit log; removing a field never deletes stored values.

**Reuse:** `validateAttributes`, `attributeFacts` already interpret a field list; they take the list from the database instead of a constant.
**Risks:** admin-defined fields without developer review can create thin or unfilterable pages; mitigate with a "publish" step that requires an SEO checklist; filtered fields need real indexes (expression indexes on JSONB keys, added by a developer when a field is marked filterable).

### 9.4 Per-category requirement matrix (what differs)

| Aspect | Photographer | Makeup | Mehendi (expected) | Editor | Studio | Videographer |
|---|---|---|---|---|---|---|
| Service coverage | One city | Up to 10 cities | City plus travel | Remote, no city | One address | City plus travel |
| Package attributes | Reels, edited photos, delivery days | Duration, people, trial, techniques | Hands, design style, duration | Turnaround, revisions | Hourly rate, area, amenities | Deliverable length, crew |
| Pricing | Fixed per tier | Fixed per tier | Per hand or per person | Per image or hour | Per hour | Per day plus deliverables |
| Availability | None | Date-based | Date-based | None | Slots | Date-based |
| Verification | Admin approval | Admin approval | Admin approval | Portfolio test | Address | Portfolio |
| Class | Tier 1 | Tier 1 | Tier 1 | Tier 1 (remote) | Tier 2 | Tier 2 |

Remote categories (editors) have no city: `vendor_service_areas` already allows many; add a "remote" flag later.

---

## 10. Search and discovery architecture

### 10.1 Approach

| Stage | Design |
|---|---|
| Now | Per-category queries behind `VerticalAdapter` (as built). Category hub, state, city, service pages unchanged |
| Phase 3 or 6 | `search_documents` (7.5). Single query for cross-category search, one ranking order, same filters (location, service, price band, rating) |
| Filters per category | Common: location, service, price, rating. Category-specific: from `filterable` fields (`attributes @>` plus expression indexes) |
| Text search | Postgres full-text on `tsv` plus `pg_trgm` for typos |
| External engine | Only when you pass about 100,000 documents, need typo tolerance or geo-radius beyond Postgres, or full-text latency fails a target. **[Assumption]** thresholds are rules of thumb, not measured |

### 10.2 Ranking across categories

- Keep ranking **within** a category (existing signals: tier, rating, price, newest, sponsored).
- A mixed list interleaves categories by their own rank rather than comparing a makeup artist to a photographer.
- Cross-category home and search pages show **sections per category**, each with its own rank, until there is enough data to justify a single score.
- New signals when transactions exist: completion rate, response time, cancellation rate. Each is one row in `ranking_rules` and one row in the signal view, per the existing design.
- Recommendations (personalised) are out of scope until behaviour data exists.

### 10.3 Reuse and risk

**Reuse:** ranking tables and queue, `package_rank`, `vendor_package_rank`, cache tags, `Offer` filter encoding.
**Change:** `getFilterOptions` returns a payload that grows with cities times services (about 150 KB locally, from `PP_IN_DATABASE_FINAL_SIGNOFF.md`); at 10 categories that must become per-category or on-demand.
**Risk:** a denormalised table can drift from source; mitigate with a rebuild function and a nightly consistency check.

---

## 11. Marketplace workflow diagrams

### 11.1 Entity lifecycle

```mermaid
stateDiagram-v2
  [*] --> Enquiry: customer sends request
  Enquiry --> Conversation: professional replies
  Enquiry --> Declined: professional declines
  Enquiry --> Expired: no reply in N days
  Conversation --> Proposal: professional sends quote
  Proposal --> Booking: customer accepts
  Proposal --> Conversation: customer asks changes
  Proposal --> Expired
  Booking --> Confirmed: slot held and (deposit paid if enabled)
  Booking --> Cancelled: either side, per policy
  Confirmed --> Completed: service delivered
  Confirmed --> NoShow
  Confirmed --> Cancelled
  Completed --> Reviewed: customer review unlocked
  Completed --> Disputed: customer or professional raises
  Disputed --> Resolved: admin decision, refund or release
  Reviewed --> [*]
  Resolved --> [*]
```

### 11.2 Payment flow (Phase 7, if D1 is yes)

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as App
  participant P as Payment provider
  participant D as Database
  C->>A: Accept proposal, pay deposit
  A->>D: Create order (pending), idempotency key
  A->>P: Create payment intent for order
  P-->>C: Hosted checkout
  C->>P: Pays
  P->>A: Signed webhook (paid)
  A->>D: Verify signature, record payment_event, mark paid, ledger entry
  A->>C: Booking confirmed, notify professional
  Note over A,D: Service delivered
  A->>D: Completed: release or settle payout minus commission
  A->>P: Payout instruction
```

Rules: the app never trusts the browser redirect, only the verified webhook; every state change goes through one function and writes a ledger entry; webhook handling is idempotent.

### 11.3 What is built when

| Capability | Phase | Notes |
|---|---|---|
| Enquiry form to one or several professionals | 6 | Replaces click tracking as the conversion event |
| Conversation (text, images) | 6 | Polling first; Supabase Realtime later [Assumption: available on the production plan] |
| Proposal / quotation | 6 | Fixed price, validity date, terms |
| Availability and booking | 6 | Date-based first |
| Deposit or full payment, refunds, payouts | 7 | Needs D1 |
| Disputes | 7 | Manual admin resolution first |
| Reviews unlocked by completed booking | 7 (or 6) | Open reviews continue for off-platform bookings |

---

## 12. Customer and professional journeys

### 12.1 Customer

| Step | Now | Target |
|---|---|---|
| Discover | Category pages, search, landing pages | Plus cross-category search |
| Evaluate | Profile, packages, portfolio, reviews | Same, plus availability and response time |
| Contact | Reveal phone and call or WhatsApp | Enquiry or "request quote" (and direct contact if D1 is no) |
| Agree | Off-platform | Proposal accepted in app |
| Pay | Off-platform | Deposit or full (Phase 7) |
| Deliver | Off-platform | Booking marked complete |
| Review | Anyone signed in as customer | Verified booking review; open review kept |

### 12.2 Professional

Register (or add a profile to an existing account), complete setup, wait for approval, add services and packages, upload portfolio, set coverage and availability, receive enquiries, send proposals, confirm bookings, deliver, receive review and payout, see analytics (the branch and photographers already show impressions and lead counts).

### 12.3 Admin

Review pending profiles and packages, moderate images and reviews, manage categories and services, handle disputes, adjust ranking and sponsorship, see marketplace metrics.

---

## 13. Admin architecture

| Area | Content | Status |
|---|---|---|
| Category management | List categories, activate or deactivate, services, SEO copy; later field definitions | Branch has services and status; definitions later |
| Professionals | Queue filtered by category, approve, reject, deactivate, edit as admin | Exists for photographers; branch adds vendors |
| Moderation | Packages, portfolio images, profile changes, review deletion | Exists; unify the queue with a category filter |
| Customers and providers | Search accounts, see profiles owned, suspend an account | New |
| Reviews and disputes | Review moderation exists; disputes new in Phase 7 | |
| Marketplace analytics | Leads, enquiries, conversion, supply per city, response times | Partially (`/admin/analytics`) |
| Ranking and sponsorship | Exists for photographers; add for vendors | Parity gap |
| Audit | Generalised `audit_log`, append-only, readable by admins | Branch has `vendor_admin_log` |
| Roles inside admin | Today a single admin role | Add finer roles (moderator, finance, support) before payments |

**Risk:** admin screens duplicated per category. Mitigation: build screens parameterised by category from the start.

---

## 14. Security and permission architecture

### 14.1 Permission model

| Subject | Can |
|---|---|
| Anonymous | Read approved, published public data (RLS as `anon`) |
| Authenticated person | Read and write own account data; send enquiries; message in own conversations; review (not own profile) |
| Profile owner | Manage own profile's rows, per profile, via `owns_profile` |
| Admin | All, always as the admin's own JWT so RLS applies; privileged actions are audited |
| Finance admin (Phase 7) | Payouts, refunds; separate from moderator |
| Service (webhooks, workers) | Narrow definer functions only |

### 14.2 Controls to add

| Area | Control |
|---|---|
| Ownership | One `owns_profile()` function in SQL and code; no policy tests the role string alone |
| Messaging | Participants-only RLS; rate limits; size limits; attachment re-encoding (reuse image pipeline); block and report; blocklist for phone numbers and links when D1 is "gated contact" |
| Contact leakage | If commission is the model, hide numbers until booking or deposit and filter numbers in messages (heuristic, not perfect) |
| Payments | Provider hosted checkout (no card data in the app); verify webhook signatures; idempotency keys; append-only `ledger_entries` with a balance check; amounts in minor units; all state changes through definer functions |
| RLS bypass | The app login bypasses RLS locally (A10). Before Phase 7, run money paths as a limited role with `SECURITY DEFINER` functions, or move the app connection to a non-bypass role and test it. Check production's role first [Assumption] |
| Payouts | KYC of professionals through the provider; no bank details stored in the app |
| Audit | Admin actions and money events logged, append-only |
| Abuse | Existing shared rate limiter; per-user limits on enquiries and messages; spam scoring later |
| Privacy | Phone and e-mail not readable by anon (existing column grants); conversation data retention policy; account deletion path including money records (legal retention) |
| Secrets | Existing rules (no service key in production, no public secrets) continue; add provider keys server-side only |
| Testing | Extend `test-rls.mjs` pattern: for every new table, tests as anon, owner, other user, admin |

**Compliance [Assumption, not researched]:** holding customer money in India normally requires a licensed payment aggregator or a provider's marketplace/split product; collecting commission, GST/TDS on payouts and refunds rules apply. Obtain legal and accounting advice before Phase 7.

---

## 15. SEO and URL architecture

| Rule | Detail |
|---|---|
| Existing URLs | `/phone-photographers/...`, `/services/...`, `/blog/...`, `/[slug]`, `/q-variant/...` unchanged, with canonicals, sitemap entries, structured data and 308 redirects intact |
| New categories | `/<category-base>/[state]/[city|service]/[service]`, profile `/<category-base>/p/[slug]` (the branch pattern) |
| Category hub | `/<category-base>` lists states and services; noindex until supply threshold |
| Index thresholds | `indexThreshold` per category (branch: makeup 3) so thin pages are not indexed; copy lowers the bar to 1, never to 0 |
| City versus service ambiguity | `/[state]/[segment]` resolves city first (`findListing`); keep; add a check that blocks a service slug equal to a city slug |
| Slug collisions | A category base path must not equal a reserved slug or a CMS landing-page slug; check at creation |
| Registry-driven routes | After DB-defined categories: one dynamic route family reading `category_definitions`, with `RESERVED_SLUGS` derived from it; existing `/phone-photographers` remains an explicit route |
| Structured data | Per category `jsonLdType` (branch) instead of the photographer-only organisation text |
| Sitemap | One sitemap function per category plus an index; today a single file with all entries |
| Brand | Site-level copy ("directory of smartphone photographers") must be generalised without hurting existing photographer pages [Decision D5] |
| International | Keep India unprefixed. A second country gets `/{country}/...`; `hreflang` and per-country sitemaps then; add `country_code` columns before it is needed |
| Changes to slugs | Redirect tables exist for photographers and cities; add the same for vendors |

**Risk:** rewriting site-wide copy or JSON-LD changes indexed pages; do it behind a test that compares photographer page metadata before and after (the branch already has an "untouched photographer" test idea).

---

## 16. Caching and performance architecture

| Topic | Design |
|---|---|
| Public pages | As today: `use cache`, narrow tags, per-category tag namespace (`makeup:`) so one category's change never flushes another |
| Private pages | Account, messaging, orders: never cached, never CDN-cached (`PRIVATE_SOURCES`) |
| Search | `search_documents` with indexes; cache popular queries with tags; free text uncached (as today) |
| Ranking | Queue and worker per category stack; unify behind one queue table when a third stack arrives |
| Messaging | Polling every few seconds initially; Realtime later; keep messages out of cached paths |
| Background work | pg_cron for ranking; a durable outbox table for notifications and webhook retries; worker may be a cron-invoked route or a small worker process once volume needs it |
| Connection pool | `max: 5` per instance behind the Supabase pooler; recheck sizing with more concurrent writers |
| Capacity | Rerun the load test after migration 0059 and again after Phase 3; baseline today is unproven [Record] |
| Payload growth | Filter option payload per category, not global |
| Media | R2 plus CDN; image variants on demand |
| Multi-instance cache | Confirm cache sharing behaviour on the chosen host (hosting undecided) |

---

## 17. API architecture

| Surface | Style |
|---|---|
| Web UI mutations | Server actions (existing) with `Result` objects and `Invalidation` |
| File upload | One route handler, profile-id aware (today per role) |
| Auth | Existing `/api/auth/*`, `/auth/callback`; unified login behaviour |
| Webhooks (Phase 7) | `/api/webhooks/<provider>`: signature check, idempotent, returns 2xx quickly, writes an event row then processes |
| Public data | Server components reading through adapters; no public JSON API yet |
| External or mobile API | Introduce `/api/v1` only when a mobile app or partner needs it; version from the start; not before |
| Errors and limits | Same `dbMessage` style mapping; rate limits per user and IP; same-origin checks stay |
| Idempotency | Required for order creation, payment, refund, payout calls |

Reuse: `sameOrigin`, `userLimit`, error mapping. Risk: accidental growth of a public API surface; keep documented endpoints in `docs/`.

---

## 18. Integration architecture

| Integration | Purpose | Status | Note |
|---|---|---|---|
| Supabase Auth | Accounts | Exists | Multi-profile changes in section 8 |
| SendPulse SMTP | E-mail | Exists | Add templates for enquiry, proposal, booking |
| Cloudflare R2 and CDN | Media and cache | Exists | |
| Sentry, GTM | Monitoring, analytics | Exist | Add conversion events for enquiries |
| Payment provider | Collect and split payments | New, Phase 7 | Candidates to evaluate: Razorpay, Cashfree, Stripe. Required features: marketplace or split payouts, refunds, webhooks, KYC. **[Assumption]** none verified |
| WhatsApp Business API / SMS | Notifications and OTP | New, Phase 6 | Costs and template approval; start with e-mail and in-app |
| Maps or geocoding | Studios, address, distance | New, with Tier 2 | |
| Realtime | Chat updates | Option | Supabase Realtime present locally; production availability unconfirmed |
| Antivirus or content moderation | Uploads, chat images | Later | Image re-encoding already removes most risk |
| Accounting export | Commission reports, GST | Later | |

Integration code lives behind small interfaces (`PaymentProvider`, `NotificationChannel`) so a provider can be replaced.

---

## 19. Migration and backward-compatibility strategy

### 19.1 Rules

1. All steps additive; no photographer row rewritten; no id changes.
2. One database change per migration file, each with a rollback script (existing convention).
3. Local and production are treated as different until `supabase migration list --linked` proves otherwise; `scripts/supabase-pp.mjs` prevents wrong-project commands.
4. Row fingerprints (md5 of normalised rows) compared before and after for every photographer table (existing practice in project notes).
5. New code deploys **after** its migration, behind flags where behaviour changes.

### 19.2 Sequence

| Step | Action | Compat check |
|---|---|---|
| 1 | Release `main` (0062, 0063, 0070 to 0072 and code) | Existing runbook, smoke tests |
| 2 | Commit Makeup admin work; rebase branch on `main`; renumber 0064 to 0070 to 0073 onwards; rename rollbacks | Conflicts resolved in the four files |
| 3 | `professional_profiles` registry + backfill (existing ids) + FKs | Fingerprints; counts equal photographers plus vendors |
| 4 | Replace one-vertical uniqueness with `(account_id, vertical)`; per-person phone rule | RLS tests; photographer phone behaviour unchanged |
| 5 | Role helpers: relax `is_customer_account`; add `owns_profile`; add role-upgrade function | Existing sessions valid; policy inventory test |
| 6 | Unified login; old portal URLs redirect | Session cookies unaffected |
| 7 | Makeup vertical inactive in production, then enabled by city | SEO thresholds block thin pages |
| 8 | Later: enquiries, bookings, orders as new tables only | No existing table altered except optional `booking_id` on reviews |

### 19.3 Existing data and URLs

| Item | Treatment |
|---|---|
| Photographers, packages, portfolio, reviews, leads | Unchanged; registry rows reference them |
| Photographer URLs and redirects | Unchanged |
| Sessions and tokens | Same claim names; role value stays |
| Landing pages | Existing rows default to `vertical = photographer` (branch) |
| Reviews | Stay valid; verified-booking badge only for new reviews |
| Rollback | Disable the category, drop new tables only while empty; registry removal is a documented rollback script |

---

## 20. Recommendations register

Each row: why, how, reuse, change, risk.

| # | Recommendation | Why | How | Reuse | Change | Risk |
|---|---|---|---|---|---|---|
| R1 | Release photographers first | Unproven production blocks everything | Runbook, backup, restore test | `docs/OPERATIONS.md` | Choose hosting; apply 0062, 0063, 0070 to 0072 | Unknown production state |
| R2 | Renumber and rebase Makeup | A1 | Commit, rebase, rename migrations | Branch | Four conflicted files | Merge mistakes |
| R3 | Keep photographers on their tables | No benefit to migrating now | Adapters and registry | `photographer-adapter.ts` | None | Two stacks persist |
| R4 | Professional registry | Real FKs for enquiries, bookings, orders | Backfill with existing ids | All tables | New table, FKs | Insert-order bugs |
| R5 | Multi-profile identity | Requirement A | Section 8 | Auth helpers | Register, login, policies | Stale claims, policy gaps |
| R6 | Hybrid relational, no EAV | Integrity and performance | Extension tables plus typed JSONB | Branch tables | Add-ons, filter indexes | Feature drift between stacks |
| R7 | DB-defined Tier 1 categories after Mehendi | Requirement 7 | `category_definitions`, `category_fields` | `verticals.ts` logic | Route registry | Thin pages from careless admin edits |
| R8 | Postgres search, `search_documents` | Cross-category search | Queue-fed table | Ranking queue | New table and queries | Drift |
| R9 | Enquiry and messaging before payments | Captures conversion with no money risk | Phase 6 | Rate limits, upload pipeline | New module | Spam and contact leakage |
| R10 | Bookings as the order model | Local dated services | Availability, holds, cancellation policy | None | New module | Double booking; mitigate with transactional hold |
| R11 | Payments only after D1 | No point without contact gating | Provider hosted checkout, ledger | None | New module, role hardening | Compliance, disputes |
| R12 | Generalise audit log and admin roles | Finance and moderation separation | Rename `vendor_admin_log` | Branch table | Roles | Over-engineering if early |
| R13 | Country and currency columns before expansion | International | Additive columns | Geography | Replace hard-coded INR and phone logic | Large surface; defer until a second country is planned |
| R14 | Capacity re-test | A13 | Load test after 0059 and after Phase 3 | `scripts/load-test.mjs` | Sizing | Findings may delay launches |

---

## 21. Risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Production not as assumed | Medium | Severe | Verify access first; backup and restore proof |
| Building transactions with no business model | High | High | D1 before Phase 7; stop after Phase 6 if not decided |
| Contact leakage defeats commission | High if open numbers stay | High | Decide gating policy early |
| Identity rework breaks sessions or policies | Medium | High | Keep claims; policy inventory; RLS tests |
| Thin pages dilute SEO | Medium | High | Thresholds, launch by city, noindex hubs |
| Two or three stacks drift | High | Medium | Shared functions, parity checklist, Phase 8 reassessment |
| Supply shortage in each category | High | High | Gate: three approved providers in each of five cities before the next category |
| Payment, tax and licensing issues | High | Severe | Legal advice, provider with marketplace product |
| Fraud, chargebacks, disputes | Medium | High | Deposits, clear cancellation policy, admin tooling |
| Messaging abuse | Medium | Medium | Rate limits, reports, filters |
| Capacity | Medium | High | Load test, search table, edge cache |
| Scope creep ("Fiverr clone") | High | High | Phase gates; delivery per business need |
| One developer bottleneck | High | Medium | Document module rules; tests as the safety net |

---

## 22. Implementation roadmap

### 22.1 Recommended sequence versus your sequence

| Your phase | Recommendation |
|---|---|
| 0 Production stability | Same; add Makeup rebase and renumbering |
| 1 Shared foundation, 2 Identity, 3 Shared profiles | Treat as **one foundation stream**, built **only as far as Makeup and Mehendi need**: registry, identity, shared rule functions. Do **not** rewrite photographer profiles, packages, portfolio or reviews into a shared model |
| 4 Makeup | Same; the branch is largely built |
| 5 Mehendi | Same, but explicitly "config-only"; measure edits needed |
| 6 Enquiries, proposals, messaging, bookings | Split into 6a (enquiries, messaging, notifications) and 6b (availability, bookings) |
| 7 Orders, payments | Only after D1; may be a separate project |
| 8 More categories | One at a time behind the supply gate; decide photographer migration with data |

### 22.2 Dependencies

```mermaid
flowchart LR
  P0[0 Release and rebase] --> P1[1 Foundation: registry]
  P1 --> P2[2 Identity]
  P2 --> P3[3 Shared services]
  P3 --> P4[4 Makeup launch]
  P4 --> P5[5 Mehendi]
  P5 --> DEF[DB-defined categories]
  P3 --> P6A[6a Enquiries and messaging]
  P6A --> P6B[6b Bookings]
  P6B --> P7[7 Orders and payments]
  D1{{D1: contact gating and payment model}} --> P7
  P5 --> P8[8 More categories]
  DEF --> P8
```

### 22.3 Phase detail

| Phase | Scope | Likely files and modules | Database | Depends on | Risks | Testing | Acceptance |
|---|---|---|---|---|---|---|---|
| 0 | Release current platform; commit and rebase Makeup; renumber | Deploy config, `docs/OPERATIONS.md`, the four conflicted files, migrations 0064 to 0070 | Pending 0062, 0063, 0070 to 0072 | PP.IN access, hosting, backup | Unknown prod | Existing suites, smoke | Live, restore proven, branch builds on `main` |
| 1 | Registry, module boundaries, audit log generalised | `lib/identity`, new migration, `db/schema` | `professional_profiles`, FKs | 0 | Insert order, FKs | New RLS and fingerprint tests | Counts match; photographer behaviour identical |
| 2 | Multi-profile identity | `lib/auth.ts`, `lib/photographer.ts`, `api/auth/*`, policies, panel switcher | Uniqueness change, helper functions, role-upgrade function | 1 | Stale claims, policy gaps | Policy inventory, session tests, cross-profile authorisation tests | One person holds two profiles, reviews as customer, cannot review own profile, old sessions work |
| 3 | Shared rule functions; shared upload route; add-ons; optional `search_documents` | `lib/marketplace/*`, upload route, `vendor_package_addons` | Add-ons table, search table (optional) | 2 | Divergence | Parity tests per stack | No behaviour change for photographers; vendor parity gaps closed |
| 4 | Makeup launch | Branch code, admin vendors, content, SEO | Category active in pilot cities | 3 | Supply, thin pages | Branch suites, `test-seo`, browser, load test | Index threshold met in pilot cities; moderation queue under one day |
| 5 | Mehendi | `verticals.ts` entry, services rows, thin routes | Rows only | 4 | Code edits needed beyond config | Same suites | Launch needs no new tables; count of code edits recorded |
| 5b | DB-defined categories (optional gate) | `category_definitions`, route registry, admin editor | Two tables | 5 | Careless admin edits | Definition validation tests | New Tier 1 category created in admin, no deploy |
| 6a | Enquiries, messaging, notifications | `lib/marketplace/enquiries.ts`, `/account`, `/pro` screens, outbox | `enquiries`, `proposals`, `conversations`, `messages`, `notifications_outbox` | 3 | Spam, leakage | RLS tests, abuse tests, load | Enquiry to reply to quote in app, rate-limited, audited |
| 6b | Availability and bookings | `lib/marketplace/bookings.ts` | `availability_rules`, `availability_blocks`, `bookings` | 6a | Double booking | Concurrency tests | No double booking under parallel requests |
| 7 | Orders, payments, refunds, payouts, disputes | `lib/marketplace/orders.ts`, ledger, webhooks | `orders`, `order_items`, `payments`, `payment_events`, `refunds`, `ledger_entries`, `payouts`, `disputes` | 6b, D1, provider | Compliance, money bugs | Webhook replay, ledger balance, reconciliation | Reconciliation equals provider report; refunds correct |
| 8 | More categories, scaling, photographer migration decision | Registry-driven routes, search engine decision | Per category | 5 or 5b | Supply, drift | Per category | Each meets supply gate before launch |

---

## 23. Open technical items to check before Phase 1

1. Production state: applied migrations, roles used by `DATABASE_URL`, backups, pg_cron version.
2. A full review of the Makeup branch code, especially authorisation in `vendor-actions.ts` and upload routes.
3. Policy inventory: every policy and function that tests the single role value.
4. Drizzle journal has one entry; confirm the team keeps hand-written SQL as the source of truth.
5. Whether Supabase Realtime is available on the production plan.
6. Load test rerun.

---

## 24. Estimated effort

My own active working time only. Excludes your review, approvals, access, content creation, supply recruitment, legal and provider onboarding, and waiting. Phases 6 and 7 are low-confidence estimates.

| Phase | Hours | Confidence |
|---|---|---|
| 0 Release and rebase | 4 to 8 | Medium (production unseen) |
| 1 Registry | 4 to 6 | High |
| 2 Identity | 10 to 16 | Medium |
| 3 Shared services | 8 to 14 | Medium |
| 4 Makeup launch | 8 to 14 | Medium (branch exists) |
| 5 Mehendi | 4 to 8 | Medium |
| 5b DB-defined categories | 12 to 20 | Low to medium |
| 6a Enquiries and messaging | 25 to 40 | Low |
| 6b Availability and bookings | 20 to 35 | Low |
| 7 Orders and payments | 60 to 110 | Low |
| 8 each new Tier 1 category | 4 to 10 | Medium |
| 8 each Tier 2 category | 20 to 40 | Low |
| Hardening, load tests, security review across phases | 15 to 30 | Medium |

Totals: phases 0 to 5 about 50 to 90 hours; adding 6a and 6b about 95 to 165; adding 7 about 155 to 275.

---

## 25. Decisions needed and assumptions

### Decisions

| ID | Decision | My recommendation |
|---|---|---|
| D1 | Keep phone and WhatsApp reveal (lead generation) or gate contact until booking or deposit (commission marketplace)? | Decide before Phase 6. Keep reveal until supply is large; add enquiries for measurement |
| D2 | One profile per person per category, or several in the same category? | One per category |
| D3 | Is a professional account also a customer account? | Yes |
| D4 | First two categories confirmed as Makeup then Mehendi? | Yes, but confirm |
| D5 | Brand: does PhonePhotography.in carry non-photography services long term? | Decide before Makeup goes public; affects copy, JSON-LD and trust |
| D6 | Payment model: deposit, full payment, commission on completed bookings, subscription? | Deposit plus commission is common for local services; needs advice |
| D7 | Countries and currencies beyond India, and when? | Add columns only when a second country is planned |
| D8 | Hosting provider | Needed before Phase 0 can finish |
| D9 | Supply gate for each new category | Three approved providers in each of five cities |
| D10 | Enquiry rules: how many professionals per enquiry, response deadline | Up to three, 48-hour expiry |

### Assumptions

- Production matches the project notes (at migration 0061, current code not deployed).
- The business remains a services directory with optional transactions, not an online delivery marketplace.
- Expected scale for the next two years is hundreds to low thousands of professionals and tens of thousands of customers.
- A single codebase and team continue.
- A provider with marketplace payments and KYC exists for the target country (not verified).

### Not done in this assessment

No production access, no benchmark, no legal or tax review, no provider evaluation, no line-by-line review of the Makeup branch.

---

## Appendix A. Deliverable index

| # | Deliverable | Section |
|---|---|---|
| 1 | Executive summary | 1 |
| 2 | Existing architecture assessment | 2, 3 |
| 3 | Recommended target architecture | 4 |
| 4 | High-level system diagram | 4.3 |
| 5 | Frontend | 5 |
| 6 | Backend and services | 6 |
| 7 | Database ER diagram | 7 |
| 8 | Account and professional identity | 8 |
| 9 | Category and service taxonomy | 9 |
| 10 | Search and discovery | 10 |
| 11 | Workflow diagrams | 11 |
| 12 | Journeys | 12 |
| 13 | Admin | 13 |
| 14 | Security and permissions | 14 |
| 15 | SEO and URLs | 15 |
| 16 | Caching and performance | 16 |
| 17 | API | 17 |
| 18 | Integrations | 18 |
| 19 | Migration and compatibility | 19 |
| 20 | Roadmap with dependencies | 22 |
| 21 | Risk assessment | 21 |
| 22 | Effort by phase | 24 |
