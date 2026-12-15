# Ranking engine

Decides the order of packages and photographers on public pages. Rank is **calculated when data changes** and stored;
a visitor's page only reads it.

```
edit / review / rule change  ->  database trigger  ->  refresh_package_rank()  ->  package_rank
visitor  ->  filter + read stored position  ->  12 ids  ->  load those 12 cards
```

## Where it lives

| Piece | File |
|---|---|
| Tables, signals, calculation, triggers | `supabase/migrations/0055_ranking_engine.sql` |
| Ordering used by public queries | `src/lib/ranking.ts` |
| Table types | `src/db/schema/ranking.ts` |
| Admin screen (`/admin/ranking`) | `src/app/admin/ranking/page.tsx` |
| Check and timing | `scripts/test-ranking.sql` |

## Signals and rules

A **signal** is one number per package, higher = better (view `package_rank_signals`).
A **rule** (table `ranking_rules`) says whether a signal is used and in which order. Rule 1 decides; rule 2 only
breaks ties of rule 1, and so on. This is not a weighted score.

| Rule | Default order | Value |
|---|---|---|
| `category` | 1 | Pro > Level 3 > Level 2 > Level 1 > New |
| `rating` | 2 | `(sum of approved ratings + 5 x site average) / (review count + 5)`, per photographer and service |
| `price` | 3 | Cheaper first |
| `newest` | 4 | Newer package first |

Because of the weighting, one 5-star review does not beat many very good ones. A photographer with no reviews counts
as the site average.

Admins change the order and switch rules on or off at `/admin/ranking`. Saving recalculates at once.

## Order of one result page

1. Sponsored placements (at most 2, one per sponsor), labelled "Sponsored".
2. Every photographer's best 2 matching packages, in rank order.
3. Their next 2, and so on.

"Price: low to high" (`?sort=price`) ignores all of the above and sorts by price only.

| Page | Ranking applied |
|---|---|
| Search, service and landing page packages | Rules, photographer limit, sponsored |
| Homepage package showcase | Rules (it already shows each photographer once) |
| `/phone-photographers/...` lists | By the photographer's best ranked package; no sponsored |
| Featured photographers on the homepage | Unchanged: picked by hand in admin |

## Sponsored placements

Added by an admin after payment is agreed outside the site: photographer, optional service, first and last day
(India time), priority (higher goes first when more than 2 run). A placement only shows where the photographer's
packages already match the visitor's filters, so a Mumbai photographer never appears under Delhi.
Cached pages pick up a start or end within their normal refresh time (up to one hour).

## When the rank is recalculated

Automatically when: a package is added or its price or service changes, a review is added, removed or its rating or
status changes, a photographer's category changes, or a rule changes. A reply or text edit does not count.

Since migration 0058 the recompute runs after the write, not inside it: the write adds a row to
`app_private.rank_queue`, the app calls `public.process_package_rank()` right after its response, and the
`process-package-rank` cron job calls it every minute (retry, and writes made outside the app). Until then a changed
package keeps its old position (a new one sorts last). Rule changes on `/admin/ranking` still apply at once, and
without an active cron job everything recomputes inside the write.

A nightly job (only where `pg_cron` is available) moves "New" to "Level 1". By hand: `select public.refresh_package_rank();`

## Adding a new factor

Example: rank by Call / WhatsApp leads.

1. New migration: recreate `package_rank_signals` with one more row in the `VALUES` list, e.g.
   `('leads', <number, higher = better>)`.
2. In the same migration insert the rule:
   `insert into ranking_rules (key, priority, enabled) values ('leads', 5, false);`
3. If the factor comes from a table that has no rank trigger yet, add one (copy `rank_on_reviews`).
   For very frequent writes such as leads, refresh on a schedule instead of on every write.
4. Add a label in `RULE_LABEL` in the admin page.

No public query or page changes.

## Speed

Measured locally on 11,778 packages:

- Picking one page of ids: about 33 ms. Card details are then loaded for 12 packages only.
- Full recalculation: about 1.4 s. It runs inside the write that caused it, so at that size a save takes that much
  longer. Visitors are not affected. If the catalogue grows past a few thousand packages, move the recalculation to
  a scheduled job (mark stale in the trigger, refresh every minute).
- Most visits are served from cache and run no query at all.

A package without a stored position is listed last instead of disappearing.

## Release

Apply migration 0055 to the database **before** deploying the code.
