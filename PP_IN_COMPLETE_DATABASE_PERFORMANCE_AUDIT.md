# PP.In: complete database performance audit

Updated 2026-12-14.

**Environment.** Local Supabase, PostgreSQL 17.12 (the brief says 16; the production version has not been read), Windows, one machine. Benchmarks ran on throwaway copies of the local database with synthetic data: **base** 3,011 photographers, 18,078 packages, 90,092 portfolio images, 69,214 reviews, 120,000 contact leads, 1,000 blog posts; **large** 10,011 photographers, 60,078 packages, 300,092 images, 230,566 reviews, 400,000 leads, 3,000 posts. Each function ran the real application code under the same database role as the app, with Next.js caching stubbed out (every call is a cache miss).

**These are synthetic local measurements, not production measurements.** Production could not be accessed: the Supabase CLI is logged into an account without access to the PP.In project. Production holds far less data, so time saved there today is much smaller.

## Architecture

postgres.js + Drizzle, pool of 5 per client, `prepare: false`, behind the Supabase transaction pooler. Public reads run as `anon` in read-only transactions with an 8 s deadline; signed-in work runs as `authenticated` with RLS; a few server-only paths connect directly on purpose. Schema: 26 tables in `public`, `app_private.rate_limits` and `app_private.rank_queue`, one view, no materialized views. Scheduled jobs: nightly rank refresh, rank queue every minute, cron history pruning.

## Findings and status

The full register with severity, cause, fix, evidence and residual risk is in `PP_IN_DATABASE_FINAL_SIGNOFF.md`, section 1. Summary: the dominant problem was per-row policy evaluation; next were unnarrowed work, unindexed sorts, synchronous rank recomputation, oversized transfers, and unpaginated or silently capped admin lists. The second pass also found two admin reports showing wrong numbers.

## By portal

- **Public:** search, showcase, listing, locations, sitemap and filters were slow or heavy; fixed. Profile, blog and slug checks were already fast.
- **Photographer:** pages already fast; price changes and replies were slow writes; package copy held a transaction open; reviews capped at 500.
- **Customer/reviewer:** review submission paid the full recompute; "My reviews" is per user and index-backed (not paginated: bounded by the packages a person can review).
- **Admin:** worst affected; also unpaginated lists, silent caps and two wrong columns.

## Second-pass sweep

Remaining explicit limits are product choices (20 top packages, 12 per public page, 8 portfolio photos, 50 newest public reviews, now stated). Remaining unbounded reads are master data (services, states, cities, brands, models, team), per-photographer detail, and a customer's own reviews. The only raw SQL built from values uses constants.

## Not covered

Production data, settings and statistics; CPU; concurrent visitor load; the Cloudflare rule; real R2.
