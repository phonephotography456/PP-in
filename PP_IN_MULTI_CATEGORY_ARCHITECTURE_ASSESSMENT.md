# PhonePhotography.in: multi-category architecture assessment

Date: 2026-12-23. Audit and planning only. No code, schema, data or infrastructure was changed. Nothing was committed or deployed.

**How to read the labels**

- **[Fact]** verified in the source or in the local database on this date.
- **[Record]** taken from project documents or notes, not re-verified.
- **[Observation]** architectural judgement.
- **[Proposal]** future design, not built.
- **[Assumption]** needs your confirmation.

**Limits of this audit**

- Production was **not** inspected. The Supabase CLI on this machine is logged into a different account. Every production statement is a [Record].
- The database facts come from the **local** PostgreSQL catalog.
- No tests or builds were run.
- The code graph was used for structure. It was built one commit behind `main` and does not cover the feature branch, so conclusions rest on source reads.

---

## 1. Executive summary

**Verdict: the platform can become multi-category. It should not be rewritten, and photographer data should not be migrated into a generic model now.**

Three things shape the plan:

1. **A second category is already largely built** on `feat/mobile-makeup-artists` (worktree `c:/tmp/pp-mua`): 3 commits (106 files, about 6,700 added lines) plus uncommitted admin work. It adds Mobile Makeup Artists using a generic `vendor_*` table set and leaves photographer tables alone. [Fact]
2. **That branch cannot be merged as it stands.** Its migration numbers clash with `main`, and four files conflict. [Fact]
3. **The photographer platform itself is not confirmed live.** The last written verdict is NO-GO, and migrations and code are ahead of production. [Record]

**Recommendation**

- Release the current photographer platform first.
- Keep the branch's generic `vendor_*` core. It is the right base for later categories.
- Before it reaches production, fix its one structural flaw: one account and one phone number can belong to only one category. This is cheap now and expensive after launch.
- Stay a modular monolith. No microservices, no EAV (entity-attribute-value) schema, no admin-built category engine.
- Launch at most one new category, then measure before adding another.

**Challenges to the brief**

- "Administrators create categories without developers" is not worth building now. A new category needs routes, SEO copy, field rules, moderation rules and a supply plan. Developer time is the small part.
- Jobs, events, equipment and brands are **not** variants of a listing with packages. Forcing them into one `listings` table creates the debt the brief wants to avoid.
- Makeup artists are not in your list of eight categories, yet they are what is built. Please confirm the direction. [Assumption]

---

## 2. Technology stack [Fact]

| Area | Current |
|---|---|
| Frontend | Next.js 16.4.6 App Router with Cache Components, React 19.3, Tailwind 4, Tiptap editor |
| Backend | Same Next.js app: server actions, route handlers, `src/proxy.ts`. No separate service |
| Database | PostgreSQL on Supabase. Drizzle ORM 0.45 for queries; hand-written SQL migrations (`supabase/migrations`) |
| Authentication | Supabase Auth (email OTP, password, Google). Role in `app_metadata.role`: `admin`, `photographer`, `customer` |
| Authorisation | Postgres RLS plus guard triggers. `withAnon` and `withUser` switch the database role per transaction |
| Storage | Cloudflare R2 through the S3 SDK (`src/lib/r2.ts`); images re-encoded with sharp |
| Hosting | Not decided. `.github/workflows/deploy.yml` fails on purpose. Dockerfile and a Vercel branch both exist |
| Caching | `use cache` with narrow tags (`src/lib/cache-tags.ts`), lifetimes per page type, optional Cloudflare purge |
| SEO | `src/lib/seo.ts`, `jsonld.ts`, `shoot-seo.ts`, `sitemap.ts`, `robots.ts`, `llms.txt`, `q-variant` routes for filtered and paged URLs |
| Background jobs | pg_cron: nightly rank refresh, 30-second rank queue, history prune |
| Integrations | SendPulse (SMTP via Supabase), Sentry, Google Tag Manager, Cloudflare, Google OAuth |
| CI | Lint, type check, migrations on an empty database, tests, build, gitleaks, image scan |

---

## 3. Frontend architecture [Fact]

### Routes

| Group | Paths |
|---|---|
| Public | `/`, `/services`, `/services/[service]`, `/search`, `/locations`, `/blog`, `/blog/[slug]`, `/[slug]` (CMS landing pages), static pages |
| Listings | `/phone-photographers`, `/[state]`, `/[state]/[segment]` (city **or** service), `/[state]/[segment]/[service]` |
| Profile | `/phone-photographers/p/[slug]`, with `?service=` served from a prerendered route |
| Portals | `/photographer/*`, `/reviewer/*`, `/admin/*`, `/login` |

`src/proxy.ts` gives real 404s, 308 redirects for renamed profiles and cities, role gating, and rewrites for SEO variants.

### Forms and journeys

Visitor: browse and filter, open a profile, reveal contact, call or WhatsApp. Reviewer: register, review a package (published at once, since migration 0049). Photographer: register, setup steps, admin approval, manage packages and portfolio. Admin: approve, moderate, manage master data and content.

### Reuse assessment [Observation]

| Reusable as is | Reusable with a small adapter | Photographer-specific |
|---|---|---|
| `Modal`, `Pager`, `Tabs`, `Skeletons`, `ImageUpload`, `PhotoGallery`, `Photo`, `Price`, `RichText*`, `Faq*`, `PageHero`, `JsonLd`, `PanelShell`, `PanelForm`, `AdminForm`, `StateCity`, `AreaSelect`, `SocialLinks*` | `FiltersBar`, `SearchFilters`, `ServiceFilters`, `ContactGate`, `Reviews`/`ReviewForm`, `Listing`, `HowBookingWorks`, `SiteHeader`, `SiteFooter` | `PhotographerCard`, `PhotographerListingPage`, `ProfileView`, `ProfileHeader`, `TierCards`, `PackageCard`, `PackageForm`, `LevelIcon`, smartphone filters |

The branch added parallel `Vendor*` components instead of generalising the right-hand column. That protects photographers but doubles future UI changes.

Responsive and visual rules (black, white, red prices, sharp corners, right-side mobile drawer) should be carried over unchanged. [Record] Responsive behaviour was not re-tested.

---

## 4. Backend architecture [Fact]

| Module | Location | Note |
|---|---|---|
| Public reads | `src/lib/public.ts` (about 920 lines) | All public queries, run as `anon` with RLS |
| Ranking | `src/lib/ranking.ts`, migrations 0055, 0058, 0059; `docs/RANKING_ENGINE.md` | Stored positions; signals are category tier, rating, price, newest; sponsored slots |
| Admin | `src/app/admin/actions.ts` (about 1,050 lines), `src/lib/admin-data.ts`, `admin.ts` | Every action goes through `asAdmin` |
| Photographer panel | `src/app/photographer/(panel)/actions.ts`, `src/lib/photographer.ts` | `asPhotographer`; admin "act as" cookie re-verified server side |
| Bulk import | `src/lib/bulk-import.ts`, `zip-guard.ts` | Excel plus image zip |
| Validation | `src/lib/validate.ts`, plus database constraints and triggers | |
| Invalidation | `src/lib/invalidate.ts`, `cache-tags.ts` | Collected in the transaction, applied after commit |

**Endpoints:** `/api/auth/{register,login,logout,verify,resend,forgot-password,reset-password,google,me,name}`, `/auth/callback`, `/api/admin/{uploads,import-template}`, `/api/photographer/uploads`, `/api/areas`, `/api/contact-lead`, `/api/impression`, `/api/csp-report`, `/api/health`, `/api/health/live`. All other writes are server actions.

**Enquiries:** there is no enquiry system. `contact_leads` records Call and WhatsApp clicks; `contact_messages` is the site's own contact form. Nothing stores a customer's requirement. [Fact]

**Security controls seen:** same-origin checks on state-changing routes, shared rate limiting (`app_private.rate_limits`), column-level `anon` grants on `photographers` (owner `email` and `user_id` are not readable), upload re-encoding, CSP (only partly enforced). This was not a penetration test.

---

## 5. Current database architecture [Fact, local]

30 tables in `public`, all with RLS enabled; 49 functions (29 `SECURITY DEFINER`); 11 enum types. Local migration history: 0000 to 0063 and 0070 to 0072.

### Tables

Key: **G** generic, **P** photographer-specific.

| Table | Purpose | PK, foreign keys, uniqueness | Type |
|---|---|---|---|
| `photographers` | Provider profile | `id`; `state_id`, `city_id`, `area_id`; unique `user_id`, `slug`; phone unique by trigger | P |
| `services` | Shoot types (effectively subcategories) | `id`; unique `slug` | P |
| `photographer_services` | Services offered, portfolio videos live on segments | `id`; photographer, service; unique pair | P |
| `packages` | Basic, standard, premium offers | `id`; photographer, service; unique (photographer, service, level) | P |
| `package_images` | Package banner | `id`; package | P |
| `portfolio_segments` | Portfolio group per service; `video_urls text[]` | `id`; photographer; unique (photographer, slug) | P |
| `portfolio_images` | Portfolio photos | `id`; segment | P |
| `service_reviews` | Reviews and replies | `id`; photographer, service, package; one live review per reviewer and target | P |
| `contact_leads` | Call and WhatsApp clicks | `id`; photographer, service, package; unique `dedup_key` | P |
| `photographer_impressions` | Card and profile views | `id`; photographer; unique `dedup_key` | P |
| `photographer_phones` | Smartphones used | `id`; photographer, model; unique pair | P |
| `smartphone_brands`, `smartphone_models` | Phone master data | unique slug (models: per brand) | P |
| `photographer_category_limits` | Services allowed per tier | PK `category` | P |
| `package_rank` | Stored ranking position | PK `package_id` | P |
| `ranking_rules` | Ranking signal order | PK `key` | G |
| `sponsored_placements` | Paid placement | `id`; photographer, service | P |
| `photographer_slug_redirects` | Old profile URLs | PK `old_slug`; photographer | P |
| `states`, `cities`, `areas` | Geography (37, 757, 24,837 local rows) | city slug unique per state; area slug unique per city | G |
| `city_slug_redirects` | Renamed city URLs | PK (state, old_slug) | G |
| `landing_pages` | CMS pages with filter preset | unique `slug`; service, state, city, brand, model | G, with P filters |
| `blog_posts`, `team_members` | Editorial | unique slug; author, reviewer | G |
| `homepage_banners`, `homepage_sections`, `site_settings` | Site content and page copy | `id` or `key` | G |
| `homepage_featured_items` | Featured cards | optional photographer | P |
| `contact_messages` | Contact form | `id` | G |

`user_id`, `reviewer_user_id` and similar point at `auth.users` with no declared foreign key in `public`. Deletion behaviour is handled by triggers and functions.

**Indexes:** good coverage for listing, admin queue and review paths (partial indexes for approved and published rows, composite indexes matching sort order). No index gap blocks this work.

**JSON fields:** `blog_posts.content`, `landing_pages.content`, `team_members.social`; `site_settings.value` holds JSON as text.

**Category-related fields:** `photographers.category` is a **quality tier** (`new`, `level_1`...`pro`), not a business category. `/admin/categorisation` manages that tier. Do not reuse the word "category" for verticals in code or schema.

---

## 6. Current ER diagram

```mermaid
erDiagram
  states ||--o{ cities : has
  cities ||--o{ areas : has
  states ||--o{ photographers : located
  cities ||--o{ photographers : located
  areas  ||--o{ photographers : located
  photographers ||--o{ photographer_services : offers
  services ||--o{ photographer_services : offered_as
  photographers ||--o{ packages : sells
  services ||--o{ packages : for
  packages ||--o{ package_images : has
  packages ||--o| package_rank : ranked
  photographers ||--o{ portfolio_segments : has
  portfolio_segments ||--o{ portfolio_images : has
  photographers ||--o{ service_reviews : receives
  services ||--o{ service_reviews : about
  packages ||--o{ service_reviews : about
  photographers ||--o{ contact_leads : receives
  photographers ||--o{ photographer_impressions : receives
  photographers ||--o{ photographer_phones : uses
  smartphone_brands ||--o{ smartphone_models : has
  smartphone_models ||--o{ photographer_phones : used
  photographers ||--o{ sponsored_placements : buys
  photographers ||--o{ photographer_slug_redirects : renamed
  cities ||--o{ city_slug_redirects : renamed
  services ||--o{ landing_pages : filters
  cities ||--o{ landing_pages : filters
  team_members ||--o{ blog_posts : writes
  photographers ||--o{ homepage_featured_items : featured
```

---

## 7. Architectural limitations

### Findings by severity

#### Critical

**C1. The vendor branch cannot be released as numbered.** [Fact]
`main` has `0070_photographer_slug_redirects`, `0071_areas`, `0072_city_slug_redirects`. The worktree has `0064` to `0069` and an uncommitted `0070_vendor_admin.sql`. Two files share version 0070, and 0064 to 0069 sort before migrations already on `main`. Once 0070 to 0072 reach production, a normal `supabase db push` will not apply the older files cleanly. `git merge-tree` also reports conflicts in `proxy.ts`, `query-variant.ts`, `db/schema/index.ts` and the photographer profile page.
**Action:** renumber the vendor migrations to 0073 onwards before merging. The local database no longer holds 0064 to 0069, so renumbering is safe locally.

**C2. Release state and recovery are unproven.** [Record]
Launch verdict NO-GO (`PP_IN_CURRENT_PROJECT_STATUS.md`, `PP_IN_DATABASE_FINAL_SIGNOFF.md`). Project notes say production is at migration 0061, application code is not deployed, and platform backups/PITR were off on 2026-12-15. `main` also needs 0062, 0063 and 0070 to 0072. Expanding the schema on top of an unreleased base compounds risk.

#### High

**H1. One account and one phone number equal one category.** [Fact, branch]
`vendors_user_id_unique`; `vertical` is stamped once into `app_metadata`; the replaced `guard_photographer_unique_numbers()` rejects a number used by any vendor. A photographer who also does makeup, or runs a studio, cannot list both. This fails requirement 6.

**H2. Two parallel stacks for the same behaviour.** [Fact, branch]
Profiles, packages, portfolio, reviews, leads, impressions, ranking, uploads, panel, admin and import each exist twice. The third category reuses `vendor_*`, so the cost stops at two stacks, but every cross-cutting change is made twice. Parity gaps already exist: vendors have no sponsored placement.

**H3. The `photographer` role now means "any provider".** [Fact, branch]
A makeup vendor has `role = photographer`. Every existing photographer-only gate must also consider `vertical`. Migration 0066 patches `is_photographer_account()`. The photographer upload route checks the role only and relies on the profile lookup to fail. No exploit was found, but new gates will easily miss this.

**H4. No filtering on category-specific attributes.** [Fact, branch]
`ListFilters` has state, city, service, tier and text only. Fields in `vendor_packages.attributes` (trial included, technique) are displayed but not filterable or indexed.

**H5. Capacity is not proven.** [Record]
Above about 25 concurrent uncached visitors on one app process, pages timed out in the local load test. That test predates migration 0059 and must be rerun before adding more listing pages.

**H6. Brand and SEO dilution.** [Observation]
Makeup artists under a domain named PhonePhotography.in, with structured data describing a "directory of smartphone photographers" (`src/lib/jsonld.ts`), weakens topical focus. Keep each vertical in its own URL tree, and do not add thin pages. The branch's three-provider index threshold is a good control.

#### Medium

| ID | Finding | Evidence |
|---|---|---|
| M1 | The application's database login bypasses RLS. Protection depends on code using `withAnon`/`withUser`; several files import `db` directly (some need to) | `postgres` has `rolbypassrls`; `db` imported in `api/contact-lead`, `api/impression`, `contact-us/actions`, `photographer-profile.ts`, others |
| M2 | Drizzle schema and SQL migrations are kept in step by hand. The Drizzle journal has one entry, so `drizzle-kit generate` would produce a wrong diff | `supabase/migrations/meta/_journal.json`, `drizzle.config.ts` |
| M3 | Each category needs edits in several hard-coded lists | `RESERVED_SLUGS`, proxy matcher, `variantOf`, sitemap, `adapterFor` |
| M4 | `/[state]/[segment]` treats the segment as a city first, then a service | `findListing` in `resolve.ts`; the sitemap already works around it |
| M5 | Ranking rebuilds positions over all packages | `refresh_package_rank()`; batched since 0058 and 0059, but grows with volume |
| M6 | Large central files make parallel category work conflict-prone | `admin/actions.ts`, `public.ts`, `admin-data.ts` |
| M7 | No customer enquiry record, so no measurable lead quality and nothing to sell per lead | `contact_leads` stores clicks only |
| M8 | Data cache is per instance by default. With several instances, a tag expiry may not reach all of them | [Observation] verify on the chosen host |

#### Low

- "Category" already means photographer tier (naming trap).
- The minimum photographer price (migration 0054) is a database constraint. Vendor minimums are application-only.
- Many root-level report files and several assistant-tool config folders add noise to the repository.

### The ten questions

| # | Question | Answer |
|---|---|---|
| 1 | Is listing tightly coupled to photographers? | On `main`, yes: tables, queries, routes, ranking, cards |
| 2 | Can photographers move to a generic model without data loss? | Yes, the columns map one to one. It is not worth it now: the risk is in triggers, RLS, ranking and URLs, not the data |
| 3 | Different attributes and forms per category? | Yes on the branch (typed config plus validated JSONB) |
| 4 | Independent filters? | Partly. Attribute filters are missing |
| 5 | Shared reviews, enquiries, accounts? | Accounts yes. Review and lead tables are duplicated. No enquiries |
| 6 | One business in several categories? | **No**, on either branch |
| 7 | Category SEO pages? | Yes, separate URL trees |
| 8 | Admin adds categories without a developer? | No, and not recommended yet |
| 9 | New categories without duplicated logic? | From the third onwards, mostly yes for "provider with packages" categories |
| 10 | Blocking technical limitations? | None fundamental. C1 and H1 must be fixed first |

---

## 8. Recommended future architecture [Proposal]

### Options compared

| Criterion | A. Tables and modules per category | B. Shared listings plus extension tables | C. Shared listings plus configurable attributes | D. Hybrid |
|---|---|---|---|---|
| Scalability | Poor beyond 2 or 3 | Good | Weak for heavy filtering if EAV | Good |
| Maintainability | Poor | Good | Medium; rules drift into data | Good |
| Integrity | Strong | Strong | Weak | Strong where it matters |
| Query performance | Good | Good | Poor with EAV | Good |
| Developer effort | High per category | Medium | High up front | Medium |
| SEO control | Full | Good | Generic pages tend to be thin | Full |
| Admin flexibility | None | Low | High | Medium |
| Long-term cost | High | Medium | High (hidden) | Lowest |

### Choice: D, applied without rewriting photographers

1. **Photographers stay on their own tables.** Treat them as the specialised first module.
2. **Every later "provider with packages" category uses `vendor_*`**, separated by `vertical`.
3. **Category-only fields** live in validated JSONB, declared in `src/lib/verticals.ts`. Promote a field to a real column or index when it must be filtered or sorted.
4. **Different kinds of content** (courses with batches, events, jobs, products) get their own relational tables when they are justified. They are not vendors.
5. **The read layer unifies** the two stacks through `VerticalAdapter` (already on the branch).
6. **One account may hold one profile per vertical** (fixes H1).

**Modular monolith, not microservices.** Current data is tiny (11 photographers and 78 packages locally), one codebase, one database, and transactions plus RLS carry the integrity rules. Microservices would add network failure modes and duplicate authorisation with no benefit.

**When to revisit a photographer migration:** only if cross-category search or ranking becomes a core feature, or the two stacks cause repeated defects. Decide it then with real numbers.

### Fixing H1 with the least change [Proposal]

No new `businesses` table yet. All changes are to objects that are not in production:

- Replace `vendors_user_id_unique` with a unique index on `(user_id, vertical)`.
- Change both phone-number triggers to reject a number only when it belongs to a **different** `user_id`.
- Derive the providers a user holds from their profile rows, not from one `app_metadata.vertical` value.
- Add a profile switcher to the panel.

Add a `businesses` table later only if one business needs several logins, shared billing or one public brand page.

The second bullet edits the existing photographer trigger, so it needs its own RLS and trigger tests.

---

## 9. Proposed database design [Proposal]

### Keep from the branch

| Table | Purpose and key columns | Keys and relationships | Indexes and constraints |
|---|---|---|---|
| `verticals` | Category registry: `key`, `name`, `status`, `max_service_areas` | PK `key` | key format check |
| `vertical_services` | Subcategories: name, slug, copy, switches | FK `vertical` | unique (vertical, slug) |
| `vendors` | Provider profile per vertical | `user_id`; FK vertical, state, city | **change** to unique (user_id, vertical); unique (vertical, slug); listing indexes |
| `vendor_services` | Services offered | FK vendor, service | unique pair |
| `vendor_service_areas` | Cities served | FK vendor, city | unique pair; partial index on active city |
| `vendor_packages` | Offers, `attributes jsonb` | FK vendor, service | unique (vendor, service, level); price checks; JSON size check |
| `vendor_portfolio_images` | Media | FK vendor, service | limit trigger |
| `vendor_reviews` | Reviews and replies | FK vendor, service, package | one live review per reviewer and target |
| `vendor_contact_leads`, `vendor_impressions` | Analytics | FK vendor | dedup key |
| `vendor_package_rank` | Ranking positions | FK package | |
| `vendor_admin_log` | Append-only admin audit | no FK on purpose | admin read and insert only |
| `landing_pages.vertical`, `.vertical_service_id` | CMS per vertical | FK | consistency trigger |

### Do not create now

| Entity in the brief | Decision |
|---|---|
| Listings, listing categories | `vendors` plus `vertical` covers it. No many-to-many is needed with one profile per vertical |
| Category attributes, options, values | Keep in code. Move definitions to a table only when four or more verticals make code edits painful. Avoid per-value EAV rows |
| Locations | `states`, `cities`, `areas` already exist |
| Services | `vertical_services` |
| Users | Supabase `auth.users` |
| Businesses | Deferred (section 8) |
| Enquiries | Add only if the product decides to capture requirements (name, city, date, message, consent, retention) |
| Subscriptions, payments | Excluded from the MVP by `docs/PhonePhotography_Project_Blueprint.md`. Design with a payment provider when a paid product is defined |
| Moderation records | Status columns plus an audit log are enough |

### How existing photographer data fits

No rows move and no IDs change.

| Existing | Role in the future model |
|---|---|
| `photographers` | The provider profile for vertical `photographer` |
| `services` | That vertical's subcategories |
| `packages`, `package_images`, `portfolio_*`, `service_reviews`, `contact_leads` | Unchanged |
| `states`, `cities`, `areas` | Shared by all verticals |
| `auth.users` | Shared identity |

### Proposed ER diagram

```mermaid
erDiagram
  auth_users ||--o| photographers : owns
  auth_users ||--o{ vendors : "owns, one per vertical"
  verticals ||--o{ vertical_services : has
  verticals ||--o{ vendors : classifies
  verticals ||--o{ landing_pages : scopes
  vendors ||--o{ vendor_services : offers
  vertical_services ||--o{ vendor_services : offered_as
  vendors ||--o{ vendor_service_areas : serves
  cities ||--o{ vendor_service_areas : covered
  cities ||--o{ photographers : located
  vendors ||--o{ vendor_packages : sells
  vendors ||--o{ vendor_portfolio_images : shows
  vendors ||--o{ vendor_reviews : receives
  vendor_packages ||--o{ vendor_reviews : about
  vendors ||--o{ vendor_contact_leads : receives
  vendor_packages ||--o| vendor_package_rank : ranked
  photographers ||--o{ packages : sells
  photographers ||--o{ service_reviews : receives
```

---

## 10. Proposed frontend structure [Proposal]

Keep explicit route folders per vertical. Do **not** use one `/[category]` dynamic route: it would collide with the `/[slug]` landing pages and weaken per-category control.

```
src/app/(site)/
  phone-photographers/...          unchanged
  mobile-makeup-artists/...        thin files calling shared vendor views
  <next-vertical>/...              same pattern
src/components/
  (shared primitives, unchanged)
  Vendor*.tsx                      shared by all non-photographer verticals
src/lib/
  verticals.ts                     config: URLs, labels, fields, filters, SEO thresholds
  vertical-adapter.ts              contract
  photographer-adapter.ts, public-vendor.ts
```

| Need | Approach |
|---|---|
| Landing and listing pages | Shared `VendorListingPage` driven by config |
| Dynamic filters | Add `filterable` to a config field; filter on `attributes`; index only filtered keys |
| Listing forms | Render from `VerticalConfig.attributes`; same validator on the server |
| Cards and detail pages | Common shape `VendorCard` / `ServiceOffer`; extra data as label and value pairs |
| Shared search | Start with a vertical selector plus per-vertical results. A mixed ranked list is not needed yet |
| SEO URLs | `/<vertical>/<state>/<city>/<service>`; profile `/<vertical>/p/<slug>` |
| Breadcrumbs and navigation | Driven by `VERTICALS`; show a category only when it has enough supply |

Existing photographer URLs, canonicals and redirects do not change.

---

## 11. Proposed backend structure [Proposal]

Keep the current layout. Split only files you must edit anyway.

| Concern | Shared | Per vertical |
|---|---|---|
| Category management | `verticals.ts`, admin screens for services and status | Config entry |
| Listing management | Vendor queries and actions | Photographer actions stay |
| Validation | `validate.ts`, `validateAttributes` | Field definitions, minimum price |
| Search and filtering | Adapter contract, pagination | Attribute filters; smartphone filters stay photographer-only |
| Reviews and leads | Moderation rules, rate limits, dedup logic (share the functions) | Two table sets |
| Media | `image.ts`, `r2.ts`, upload checks | Slot and limit rules |
| Admin APIs | `asAdmin`, audit, invalidation | Screens parameterised by vertical |
| Permissions | `requireRole`, RLS | Add one helper that returns the profiles a user owns |

Rule for new code: request-path queries go through `withAnon` or `withUser`. Each direct `db` use needs a comment saying why.

---

## 12. Admin panel recommendations [Proposal]

| Capability | Recommendation |
|---|---|
| Activate or deactivate a category | Build: `verticals.status` already exists; make every public query honour it and test that |
| Create and edit subcategories (services) | Build: same screen pattern as current master data |
| Manage submissions | Build: vertical filter on the queue (started in the uncommitted `admin/vendors`) |
| Category SEO copy | Reuse Page Details and landing pages |
| Required fields, attributes, filters, SEO templates | Keep in code for now |
| Create a whole new category | Keep as a developer task (checklist in the branch's `docs/VERTICALS.md`) |

---

## 13. Category strategy [Proposal; market and revenue views are judgement, not data]

| Category | Fit with current build | Special needs | Revenue potential | Timing |
|---|---|---|---|---|
| Photographers | Live module | None | Sponsored placement, featured | **Now**: release and grow supply |
| Mobile makeup artists (built, not in your list) | `vendor_*` | Already built | Sponsored placement; wedding demand | First addition, **if** you confirm it |
| Photo editors and editing services | Good: packages, portfolio | Turnaround, before and after, remote service (not city based) | Medium | Next candidate |
| Studios and rental spaces | Fair | Hourly pricing, amenities, address and map, later availability | Medium to high | After one successful addition |
| Education and courses | Partial | Batches, dates, curriculum, seats | High if supply exists | Later, own tables |
| Equipment and accessories | Poor | Catalogue, stock, affiliate or commerce rules | Affiliate first | Later; start with blog and affiliate links |
| Brands | Poor | Brand pages, sponsorship contracts | Sponsorship | Sell as sponsorship, not as a category |
| Jobs and freelancers | Poor | Expiry, applications, fraud control | Low to medium | Defer |
| Communities and events | Poor | Dates, registration, moderation | Low | Defer; publish as content |

**Do not** open several at once. Each needs supply recruitment and moderation, and empty pages hurt SEO.

**Gate for the next category** (suggested, please adjust): the previous one has at least three approved providers in each of five cities, a measured lead volume, and a moderation queue cleared within a day.

---

## 14. Migration strategy [Proposal]

1. **Release `main` first** using the existing runbook (`docs/OPERATIONS.md`): confirm backup and restore, apply pending migrations, deploy, smoke test.
2. Rebase the vendor work on `main`. Commit the uncommitted admin work first so it cannot be lost.
3. Renumber vendor migrations to 0073 onwards; rename the matching rollback files.
4. Apply the H1 changes as new migration files.
5. Rehearse on a copy of production data. Compare row counts and row fingerprints of all photographer tables before and after.
6. Deploy the database, then the code, with the `makeup` vertical **inactive**.
7. Verify photographer behaviour, then activate the vertical.

All steps are additive. Two existing functions change (`guard_photographer_unique_numbers`, `is_photographer_account`); both need explicit tests and have rollback scripts.

**Rollback:** set the vertical inactive first. Run the schema rollback only while no real vendor data exists.

---

## 15. Implementation roadmap and engineering effort

Effort below is **my own active working time** as a rough estimate. It excludes your reviews, approvals, account access, DNS, hosting decisions and waiting. Uncertainty is high for phases 0 and 8 because production has not been seen.

| Phase | Scope and likely files | DB changes | Depends on | Main risks | Testing | Acceptance | Effort |
|---|---|---|---|---|---|---|---|
| 0. Release current platform | Deploy config, runbook | Pending 0062, 0063, 0070 to 0072 | PP.IN access, hosting choice, backup | Unknown production state | Existing suites, smoke test | Live, health check green, restore proven | 3 to 6 h |
| 1. Architectural foundation | Rebase branch; `proxy.ts`, `query-variant.ts`, `db/schema/index.ts`, profile page | Renumber only | Phase 0, direction confirmed | Conflict mistakes | Lint, types, untouched-photographer check | Branch builds on `main` | 1 to 2 h |
| 2. Database | Migrations, rollbacks | H1 changes | 1 | Trigger or RLS regression | `test-rls`, `test-database`, `test-vendor-db` | Photographer fingerprints identical; one user can hold two profiles | 2 to 3 h |
| 3. Backend | `vendor-queries.ts`, `vendor.ts`, panel actions, auth helpers | None | 2 | Permission gaps between verticals | Cross-vertical authorisation tests | No user can read or write another's profile in any vertical | 3 to 5 h |
| 4. Frontend | Vendor views, profile switcher, attribute filters, navigation | Index for filtered keys if needed | 3 | SEO regressions | `test-seo`, `test-variants`, browser checks, mobile widths | Photographer HTML metadata unchanged | 3 to 5 h |
| 5. Admin | `admin/vendors`, queue filter, status switch | 0070 vendor admin (renumbered) | 3 | Acting on the wrong vertical | `test-vendor-admin`, `test-admin` | Full moderation works per vertical | 2 to 3 h |
| 6. First added category | Content, services, seed providers | Data only | 4, 5 | No supply | Manual journey | Meets index threshold in pilot cities | 1 to 2 h plus your content |
| 7. Testing and validation | All suites, load test | None | 6 | Capacity | Full run, load test after 0059 | Agreed latency target met | 2 to 4 h |
| 8. Production release | Deploy, activate vertical | Apply new migrations | 7 | Migration order, cache | Smoke tests, monitoring | No rise in errors; photographer URLs intact | 2 to 4 h |

The estimate assumes the branch code is sound. It was reviewed for structure here, not line by line. Run a full code and security review before phase 8.

### Preservation checklist (every phase)

- URLs under `/phone-photographers`, `/services`, `/blog`, `/[slug]` unchanged; existing 308 redirects kept.
- Canonicals, sitemap entries and structured data for photographer pages unchanged.
- No photographer row rewritten.
- Existing endpoints keep their request and response shapes.
- Existing sessions and roles keep working with no `vertical` claim.
- Reviews, leads and admin functions behave as before.

---

## 16. Risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Migration order breaks a production push | High if unchanged | High | C1 renumbering, dry run |
| Data loss with no usable backup | Unknown | Severe | Confirm backup and restore before any push |
| Wrong Supabase project targeted | Has happened locally | Severe | Use `scripts/supabase-pp.mjs`; check the project list before every command |
| Cross-vertical permission gap | Medium | High | One ownership helper; authorisation tests |
| Thin category pages hurt rankings | Medium | High | Index thresholds; launch by city |
| Two stacks drift apart | High | Medium | Share functions for validation, moderation and leads; parity checklist |
| Capacity failure at launch | Medium | High | Load test, pooler and instance sizing, edge cache |
| Over-building a category engine | Medium | Medium | Hold the "do not create" list in section 9 |

---

## 17. What to retain, redesign and leave alone

**Retain:** Next.js monolith; Supabase Postgres with RLS and guard triggers; R2 media pipeline; tag-based cache invalidation; SEO rules in `seo.ts`; CMS and landing pages; geography tables; the branch's `verticals.ts`, adapter contract, attribute validator and `vendor_*` core.

**Redesign (small, targeted):** one-account-one-category constraints; migration numbering; provider role and ownership helper; attribute filtering; hard-coded vertical lists (derive from `VERTICALS` where the framework allows).

**Do not touch:** photographer tables and IDs; photographer URLs; the ranking engine for photographers; authentication provider; existing RLS policies except where a test proves a need.

---

## 18. Final recommendations and decisions needed

The platform is suitable for this transformation, **after** it is released and with the two fixes (migration order, one account in several categories).

Please decide:

1. Release the photographer platform before any category work? (Recommended: yes.)
2. Is Mobile Makeup Artists still the first added category?
3. May one business hold profiles in several categories? (Recommended: yes, one per category.)
4. Should the site capture enquiries, or keep click-to-contact only?
5. Does the PhonePhotography.in brand carry non-photography services, or should a broader brand be considered before more categories?
6. Which hosting provider?
7. How will the first category make money: sponsored placement, subscription or lead fee?

### Assumptions to confirm

- Production matches the project notes (at migration 0061, application code not yet deployed).
- The goal is a lead-generation directory, not online booking or payment.
- Expected scale for the next year is hundreds to low thousands of providers.
