# PP.In: database optimisation implementation report

Updated 2026-12-14. Nothing was deployed, committed, pushed or applied to production.

**Environment.** Local Supabase, PostgreSQL 17.12 (the brief says 16; the production version has not been read), Windows, one machine. Benchmarks ran on throwaway copies of the local database with synthetic data: **base** 3,011 photographers, 18,078 packages, 90,092 portfolio images, 69,214 reviews, 120,000 contact leads, 1,000 blog posts; **large** 10,011 photographers, 60,078 packages, 300,092 images, 230,566 reviews, 400,000 leads, 3,000 posts. Each function ran the real application code under the same database role as the app, with Next.js caching stubbed out (every call is a cache miss).

**These are synthetic local measurements, not production measurements.** Production could not be accessed: the Supabase CLI is logged into an account without access to the PP.In project. Production holds far less data, so time saved there today is much smaller.

## Pass 1

- **0056:** admin and owner policies apply to `authenticated` only; ownership evaluated once per statement; `is_admin()` wrapped; category-limit function skipped while no limit exists.
- **0057:** four indexes, one dropped; replies no longer recompute ranks; `work_mem` for the recompute.
- Query rewrites: totals in the ranking query, grouped photographer positions, showcase in two steps, admin badges, image counts.

## Pass 2

- **0058:** rank queue, background processing, paged photographer reviews.
- Compact filter options; grouped coverage query; cached sitemap; compact page links.
- Admin pagination and a searchable photographer picker; silent caps removed.
- Package copy no longer holds a transaction during file copies.
- Admin ranking reads ratings in one query.
- Fixed: categorisation service counts, service-count "Last updated", reserved slug `og`.
- Stale test suites brought up to the current product; upload storage can be fully emulated.

## Connections and resources

Pool: 5 per client, 20 s idle timeout, transaction pooler compatible. The proxy bundle holds its own client, so one instance can use about 10 connections (13 idle seen locally with a server and tools; not broken down). No change. No transaction is held across external calls on the upload and copy paths. `package_rank` is rewritten on each recompute, so autovacuum matters there; queuing also batches recomputes.

## Caching

Lifetimes match the targets (home 30 min, state 60, city 25, profile 20, service 30, blog 24 h) in the Next.js cache and the Cloudflare headers. Added: sitemap (1 h, tag-invalidated) and a second expiry of the affected tags after a rank recompute. Authenticated areas stay `private, no-store`. The Cloudflare rule itself was not checked.

## Issue register, benchmarks, tests, files, production steps and rollback

See `PP_IN_DATABASE_FINAL_SIGNOFF.md` (register, tests, production) and `PP_IN_SLOW_QUERY_ANALYSIS.md` (benchmarks).
