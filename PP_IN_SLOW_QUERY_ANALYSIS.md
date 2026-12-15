# PP.In: slow query analysis

Updated 2026-12-14 after the second optimisation pass.

**Environment.** Local Supabase, PostgreSQL 17.12 (the brief says 16; the production version has not been read), Windows, one machine. Benchmarks ran on throwaway copies of the local database with synthetic data: **base** 3,011 photographers, 18,078 packages, 90,092 portfolio images, 69,214 reviews, 120,000 contact leads, 1,000 blog posts; **large** 10,011 photographers, 60,078 packages, 300,092 images, 230,566 reviews, 400,000 leads, 3,000 posts. Each function ran the real application code under the same database role as the app, with Next.js caching stubbed out (every call is a cache miss).

**These are synthetic local measurements, not production measurements.** Production could not be accessed: the Supabase CLI is logged into an account without access to the PP.In project. Production holds far less data, so time saved there today is much smaller.

## Root causes, by impact

1. **Per-row policy functions** (`is_photographer_owner`, `service_within_category_limit`): one public package count took 2.2 s and 155,000 buffer hits. Migration 0056 alone: search 4.3 s → 0.45 s, admin packages 6.8 s → 0.23 s.
2. **Work before narrowing:** showcase cards for every match; ranking subquery per photographer before `LIMIT`.
3. **Full sorts for one page** in admin lists.
4. **Recompute inside writes:** all ranks on each review or price change.
5. **Excess transfer:** every filter combination to the browser; every photographer into dropdowns; thousands of rows grouped in JavaScript.

## Before and after (base size)

"Before" is the original code and policies. p50 is wall time; "DB ms" and "Buffers" come from `pg_stat_statements`; "Stmts" counts statements per call; "Bytes" is the size of the returned data. Wall times were measured in separate sessions, so compare DB ms and buffers for small differences. n/a = the function did not exist.

| Function | p50 before | p50 after | DB ms before | DB ms after | Buffers before | Buffers after | Stmts before | Stmts after | Bytes before | Bytes after |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| public.getFilterOptions | 2464.3 | 407.6 | 2229.4 | 359.3 | 147387 | 227205 | 9 | 9 | 4523140 | 148906 |
| public.searchPackages(all) | 4338.9 | 225.4 | 4251.2 | 205.3 | 327268 | 107984 | 7 | 6 | 7147 | 7113 |
| public.searchPackages(service) | 504.1 | 41.5 | 466 | 21.8 | 29775 | 16784 | 7 | 6 | 7308 | 7326 |
| public.searchPackages(city) | 113.4 | 17.6 | 64.1 | 2.3 | 5339 | 2428 | 7 | 6 | 7105 | 7097 |
| public.searchPackages(page 200) | 3863.6 | 205.8 | 3814.6 | 192 | 327276 | 107991 | 7 | 6 | 7129 | 7213 |
| public.searchPackages(price sort) | 3614.4 | 207.1 | 3670.7 | 191.3 | 327272 | 107997 | 7 | 6 | 7151 | 7143 |
| public.searchPackages(q) | 508.2 | 110.2 | 449 | 90.3 | 16530 | 7056 | 7 | 6 | 7140 | 7199 |
| public.getServiceShowcase | 4226.1 | 35.9 | 4147.9 | 18.8 | 578785 | 16671 | 5 | 6 | 2447 | 2455 |
| public.listPhotographers(all) | 1741.5 | 43.1 | 1777.6 | 28.9 | 188578 | 2473 | 7 | 6 | 3619 | 3598 |
| public.listPhotographers(city) | 47 | 30.9 | 25.4 | 18 | 3329 | 1961 | 7 | 6 | 3616 | 3592 |
| public.getLocationStrip | 14.2 | 14.7 | 0.1 | 0.1 | 3 | 3 | 6 | 6 | 2 | 2 |
| public.getFeaturedPhotographers | 21.2 | 12.5 | 1.9 | 0.9 | 142 | 103 | 6 | 6 | 1334 | 1334 |
| public.getStatesWithCounts | 323 | 40.1 | 299.6 | 26.1 | 35986 | 41146 | 5 | 5 | 2645 | 2645 |
| public.getLocations | 299.4 | 23.2 | 305.3 | 11.9 | 33802 | 20085 | 5 | 5 | 6704 | 6704 |
| public.resolveListing | 17.7 | 11.4 | 0.1 | 0.1 | 4 | 4 | 7 | 7 | 962 | 962 |
| public.countPhotographers(city) | 10.4 | 5.8 | 0.2 | 0.1 | 84 | 84 | 5 | 5 | 2 | 2 |
| public.getFilterOptions(budget) | n/a | 349.5 | n/a | 296.9 | n/a | 227205 | n/a | 9 | n/a | 168868 |
| public.listPhotographers(page 100) | n/a | 55.1 | n/a | 41.8 | n/a | 15474 | n/a | 6 | n/a | 3653 |
| public.getBlogPosts(80) | n/a | 8.7 | n/a | 0.6 | n/a | 66 | n/a | 6 | n/a | 1392 |
| public.sitemap(full) | n/a | 224 | n/a | 185.9 | n/a | 118886 | n/a | 9 | n/a | 601722 |
| public.getCoverage(all) | 1724.7 | 160.2 | 1684.1 | 153.2 | 123468 | 59425 | 5 | 5 | 11539 | 11539 |
| public.getCoverage(city) | 39.3 | 8.9 | 23.8 | 1.1 | 2069 | 1249 | 5 | 5 | 894 | 894 |
| public.getProfile | 19.7 | 14.3 | 1.5 | 0.3 | 71 | 48 | 7 | 7 | 1557 | 1557 |
| public.getProfileService | 43.1 | 28.1 | 4.4 | 0.5 | 314 | 252 | 13 | 13 | 6027 | 6027 |
| public.getBlogPosts(1) | 10.4 | 9.2 | 0.3 | 0.2 | 36 | 36 | 6 | 6 | 1350 | 1350 |
| public.getBlogPost | 11 | 8.9 | 0.2 | 0.1 | 3 | 3 | 5 | 5 | 10407 | 10407 |
| public.sitemapData | 3379.7 | 215.8 | 3391.1 | 196.4 | 278622 | 118886 | 9 | 9 | 480801 | 480801 |
| proxy.listingCheck | 15.5 | 10.5 | 0.1 | 0.1 | 4 | 4 | 7 | 7 | 962 | 962 |
| proxy.profileCheck | 10.5 | 6.5 | 1 | 0.1 | 60 | 37 | 5 | 5 | 45 | 45 |
| admin.getAdminBadges | 3964.3 | 91 | 3959.6 | 84.1 | 989997 | 136511 | 4 | 4 | 35 | 35 |
| admin.getDashboard | 2072.8 | 53.6 | 2149.7 | 41.2 | 204609 | 38050 | 7 | 7 | 1467 | 1467 |
| admin.getPhotographers | 112.1 | 19.5 | 103.5 | 5.4 | 19154 | 6113 | 4 | 4 | 9012 | 9012 |
| admin.getPhotographers(q) | 113.4 | 25.8 | 95.7 | 11.9 | 17909 | 5507 | 4 | 4 | 9118 | 9118 |
| admin.getPhotographerDetail | 42 | 26.5 | 7.8 | 1.5 | 1357 | 809 | 13 | 13 | 27535 | 27535 |
| admin.getReviews | 2656.7 | 9.4 | 2661.1 | 0.6 | 244360 | 256 | 5 | 5 | 12192 | 8396 |
| admin.getReviews(photographer) | 24.3 | 10.2 | 4 | 0.5 | 330 | 160 | 5 | 5 | 12190 | 12190 |
| admin.searchPhotographers | n/a | 9.4 | n/a | 3.2 | n/a | 500 | n/a | 4 | n/a | 1481 |
| admin.searchPhotographers(empty) | n/a | 7.4 | n/a | 1.5 | n/a | 524 | n/a | 4 | n/a | 1487 |
| admin.getPackages(page 500) | n/a | 141.6 | n/a | 133.1 | n/a | 193453 | n/a | 4 | n/a | 5344 |
| admin.getLandingList | n/a | 4.5 | n/a | 0 | n/a | 0 | n/a | 4 | n/a | 27 |
| admin.getMasterData | 2798.3 | 25.4 | 2756.1 | 14.8 | 134503 | 4021 | 6 | 6 | 10375 | 10375 |
| admin.getLocations | 108.9 | 10.4 | 95 | 3 | 19069 | 1003 | 6 | 6 | 30194 | 30194 |
| admin.getPackages | 6805.2 | 9.2 | 8340.4 | 0.5 | 509052 | 239 | 4 | 4 | 5402 | 5402 |
| admin.getPortfolioImages | 5645.3 | 26.6 | 5836 | 20.9 | 1663303 | 34178 | 4 | 4 | 3935 | 3935 |
| admin.getPortfolioImages(pending) | 6235.5 | 30.6 | 7732.8 | 21.3 | 1663303 | 35534 | 4 | 4 | 4083 | 4083 |
| admin.getHomepage | 235.8 | 11.8 | 128.4 | 0.5 | 8884 | 27 | 11 | 10 | 219007 | 17612 |
| admin.getBlogList | 31.3 | 7.2 | 3.1 | 0.5 | 34 | 33 | 4 | 4 | 167787 | 4051 |
| admin.getBlogList(page 40) | n/a | 5.6 | n/a | 0.6 | n/a | 33 | n/a | 4 | n/a | 4045 |
| admin.getNewContactCount | n/a | 6.9 | n/a | 0.4 | n/a | 48 | n/a | 4 | n/a | 2 |
| admin.getContactMessages | 65 | 5.6 | 21.8 | 0.1 | 508 | 4 | 4 | 4 | 88051 | 4273 |
| admin.getCategorisation | 206 | 10.2 | 152.9 | 2.5 | 9628 | 779 | 5 | 5 | 185661 | 4580 |
| admin.getServiceCounts | 6080.7 | 17.8 | 6294.1 | 4.8 | 210485 | 1827 | 7 | 7 | 483622 | 11487 |
| admin.getPhotographerAnalytics | 32 | 10.5 | 3.4 | 0.4 | 149 | 69 | 5 | 5 | 1932 | 1932 |
| admin.getRanking | 3806.1 | 123.9 | 3780 | 104.6 | 295030 | 113643 | 8 | 8 | 205216 | 4619 |
| photographer.panelGate | 15.2 | 7.6 | 0.2 | 0.1 | 6 | 3 | 4 | 4 | 4 | 4 |
| photographer.getDashboardData | 46.1 | 24.9 | 4.8 | 0.5 | 633 | 371 | 9 | 9 | 913 | 913 |
| photographer.getProfileData | 36.4 | 12.5 | 0.9 | 0.4 | 32 | 20 | 9 | 9 | 21234 | 21234 |
| photographer.getServicesData | 60 | 23.4 | 7.7 | 0.5 | 384 | 190 | 10 | 10 | 8356 | 8356 |
| photographer.getPortfolioData | 56.8 | 14.1 | 5.3 | 0.3 | 580 | 327 | 7 | 7 | 8126 | 8126 |
| photographer.getReviewsData | 21.9 | 8.6 | 0.6 | 0.9 | 94 | 115 | 5 | 5 | 9740 | 8147 |

Temporary blocks written: none observed in these reads at either size. The rank recompute previously sorted on disk and now has 32 MB `work_mem`.

## Writes

| Write | Before | After |
|---|--:|--:|
| Review submission | 2,100 ms | 4 ms |
| Price change | 2,079 ms | 3 ms |
| Photographer reply | 2,591 ms | 20 ms |
| Background recompute (not on a user request) | n/a | 0.9–1.4 s base, 2.6 s large |

## Large size (60,078 packages), after

Search 0.64 s; search by city 0.11 s; showcase 0.20 s; listing 0.09 s; filter options 1.08 s (288 KB); coverage 0.61 s; sitemap 0.80 s; admin badges 0.22 s; admin dashboard 0.17 s; admin packages 0.01 s; admin ranking 0.75 s. "Before" was not measured at this size.

## Not measured

Production statistics, API response times over HTTP before and after, concurrent visitor load, database CPU.
