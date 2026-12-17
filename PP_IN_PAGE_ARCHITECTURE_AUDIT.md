# PhonePhotography.in: Page architecture and thin content audit (Phase 2)

Audit date: 16 December 2026. Status: **rules approved and implemented locally (Priority 1 and 2). Not committed or deployed; no data changed.** Counts below describe the live site before release.

## Evidence and limits

- Source: a crawl of the live site (`phonephotography.in`) and the routing and query code in this repository.
- No production database access: the Supabase CLI is logged into another project and no PP.IN token is saved.
- Unknown as a result: pending, inactive and draft profiles, approved profiles with no published package, unpublished blog posts, landing pages that are not in the sitemap, and empty cities.
- No Search Console data. Nothing here says whether a URL is indexed by Google. "Indexable" means the page allows indexing.
- The live site does not include the uncommitted work in the local tree.

## Summary of findings

1. **No profile has a portfolio.** All 21 profiles show "No ... portfolio images yet" and no video, on every service tab.
2. **Listing pages have little written content.** Live state, city and service pages have a one-paragraph factual intro generated from the listings below the cards. Only two service pages (bike delivery, engagement) have hand-written text. (Corrected: an earlier version of this report said there was none.)
3. **23 indexable pages add little or nothing** beyond another page (9 city + service, 14 state + service).
4. **The sitemap matches the robots directives today.** All 79 sitemap URLs are indexable and self-canonical.
5. **The uncommitted SEO text would add false claims** (see Priority 1).

## A. Page type summary (public pages found)

"Needs review" counts indexable pages that need a change or an improvement.

| Page type | Total pages | Indexable | Noindex | Needs review |
|---|---:|---:|---:|---:|
| Homepage | 1 | 1 | 0 | 0 |
| All photographers (`/phone-photographers`) | 1 | 1 | 0 | 0 |
| Hubs (`/services`, `/locations`) | 2 | 2 | 0 | 0 |
| Static (earn, about, contact, privacy, terms) | 5 | 5 | 0 | 0 |
| National service | 8 | 8 | 0 | 8 |
| State | 3 | 3 | 0 | 3 |
| City | 5 | 5 | 0 | 5 |
| State + service | 24 | 15 | 9 | 14 |
| City + service | 40 | 16 | 24 | 9 |
| Photographer profiles (in sitemap) | 21 | 21 | 0 | 21 |
| Blog list and article | 2 | 2 | 0 | 1 |
| Search | 1 | 0 | 1 | 0 |
| Custom landing pages (`/<slug>`) | 0 found | 0 | 0 | unknown |
| **Total** | **113** | **79** | **34** | **61** |

Parameter URLs behave correctly: filters and `/search` are noindex, pages past the last result are noindex, `?service=` on a profile canonicalises to the profile, and login and panel pages are noindex.

Generation: all listing and profile pages are generated from the database. Build time prerenders up to 200 per route; others render on first request. Admins control page titles, H1, landing pages and blog posts.

## B. Individual page decisions

`PP` means `/phone-photographers`.

### City + service: set noindex, remove from sitemap (9)

Current status: indexable, in sitemap. Finding: one photographer; the page shows the same packages as that photographer's profile. Return to indexable automatically at two photographers, or when admin copy exists.

| URL | Only photographer's profile slug |
|---|---|
| `PP/karnataka/bangalore/baby-photoshoot` | `ig-videography` |
| `PP/karnataka/belagavi/birthday-photoshoot` | `nb-nillya` |
| `PP/karnataka/belagavi/reels-shoot` | `vs-creation` |
| `PP/kerala/kochi/reels-shoot` | `prime-pixelx` |
| `PP/kerala/thrissur/pre-wedding-photoshoot` | `shots-by-benedict` |
| `PP/kerala/thrissur/wedding-photography` | `falco-creation` |
| `PP/telangana/hyderabad/baby-photoshoot` | `bhasker-creations` |
| `PP/telangana/hyderabad/bike-delivery` | `vybex-visuals` |
| `PP/telangana/hyderabad/pre-wedding-photoshoot` | `reelix` |

### State + service covered by one city: consolidate (6)

Current status: indexable, in sitemap. Finding: same photographers as the city + service page, which stays indexable. Action: canonical to the city page, remove from sitemap.

`PP/karnataka/{bike-delivery, car-delivery, engagement-photoshoot, pre-wedding-photoshoot, wedding-photography}` and `PP/telangana/wedding-photography`.

### State + service with one photographer: set noindex, remove from sitemap (8)

Current status: indexable, in sitemap. Finding: same single photographer as a city + service page that will itself be noindex. A canonical to a noindex page sends mixed signals, so use noindex with a self canonical.

`PP/karnataka/{baby-photoshoot, birthday-photoshoot}`, `PP/kerala/{pre-wedding-photoshoot, reels-shoot, wedding-photography}`, `PP/telangana/{baby-photoshoot, bike-delivery, pre-wedding-photoshoot}`.

### Keep indexable, improve

| URL | Page type | Finding | Action | Reason |
|---|---|---|---|---|
| All 21 profiles | Profile | No portfolio image or video. About text (84 to 154 words) is unique; packages and contact buttons present | Collect portfolio work | A customer cannot judge a photographer without their work. Noindex would remove every profile |
| All 8 `/services/*` | Service | Generated intro only, except bike delivery and engagement | Add original copy | Distinct national search intent |
| `/services/birthday-photoshoot` | Service | One photographer, in Belagavi | Recruit supply | Nationwide page with one provider |
| 3 state pages, 5 city pages | Location | Generated intro only | Add original local copy | Main local search intent |
| `PP/telangana` | State | Same 4 photographers as Hyderabad | Keep; write state-level copy | Navigation hub |
| `PP/kerala/kochi` | City | One photographer | Keep; recruit supply | City search is a distinct intent |
| `/blog/is-phone-photography-a-real-thing` | Article | No link in the body text to services or locations; no author shown | Add 3 to 5 contextual links and an author | Trust and internal linking |

### No change

`PP/karnataka/reels-shoot` (two cities), the other 7 indexable city + service pages (two or more photographers), homepage, hubs, static pages, blog list, and the 34 noindex pages. Empty combinations should keep returning 200 with noindex: they become useful when supply arrives. No page needs a redirect, 404 or 410.

## C. Indexability policy

A page is indexable only if it returns 200, is published or approved and active, is not a filtered view, and meets its type's rule.

| Page type | Rule |
|---|---|
| Home, static | Always |
| Browse and hubs | At least one eligible listing |
| National service | At least one published package from an approved photographer |
| State, city | At least one eligible photographer |
| City + service | Two or more eligible photographers, or admin-written copy for that path |
| State + service | Admin-written copy, or two or more cities: index. One city and two or more photographers: canonical to the city page. One city and one photographer: noindex |
| Profile | Approved, with at least one published package in an active service. Portfolio is a quality goal, not yet a gate |
| Blog, landing | Published and marked indexable; landing pages also need results |
| Search, filters, login, panels, admin | Never |

The sitemap lists a URL only when it is indexable and self-canonical. Noindex pages are not blocked in `robots.txt`.

The two-photographer rule applies only to location + service combinations, because a single-provider combination repeats a profile. Revisit portfolio as a profile gate once most profiles have one.

## D. Duplicate and thin content

| Overlap | Pages |
|---|---|
| State + service identical to city + service | 14 (7 Karnataka, 3 Kerala, 4 Telangana) |
| National, state and city service pages all identical | car delivery (5 photographers), engagement (2), birthday (1) |
| State page identical to city page | Telangana and Hyderabad |
| City page and city + service page with the same single photographer | Kochi and Kochi reels shoot |

Profiles: no duplicated about text and no byte-identical package images across photographers. Blog: one article, so no overlap. Slugs for two profiles differ from the displayed name (`prime-pixelx` shows "The SJ Frame"); keep the URLs, and confirm the names are correct.

## E. Recommended architecture

The current URL structure is sound. Keep it.

```
/
├── /services → /services/{service}                      national intent
├── /locations → PP/{state}                              regional hub
│                 └── PP/{state}/{city}                  primary local page
│                        └── PP/{state}/{city}/{service} index at 2+ photographers
│                 └── PP/{state}/{service}               index at 2+ cities
├── PP → PP/p/{profile}                                  conversion page
├── /blog → /blog/{article}                              link to services and cities
└── /{landing-slug}                                      only with its own intent and results
```

## Proposed changes, by priority

**Priority 1: fix the uncommitted SEO text before it ships.** `src/lib/shoot-seo.ts` puts "from ₹1,999" and "delivered in 2 days" on every location and service page. Live descriptions show wedding from ₹9,999, engagement from ₹2,999 and pre-wedding from ₹2,000. The same work also removes the factual intro (photographer count and lowest price), and two SEO tests now fail. Fix: take the price from the listings or drop it, confirm or drop the delivery claim, and restore the factual intro. Impact: avoids misleading search snippets.

Note: the price was made fixed text on purpose, according to the comment in that file. This needs your decision.

**Priority 2: apply the combination rules.** Indexable pages and sitemap URLs go from 79 to 56 (9 city + service noindex, 8 state + service noindex, 6 state + service canonical). No URL or page is removed. Files:

- `src/components/PhotographerListingPage.tsx`: index and canonical rule.
- `src/lib/sitemap-data.ts` and `src/app/sitemap.ts`: the same rule.
- `src/lib/seo.ts`: one shared rule function used by both.
- `scripts/test-seo.mjs`: cases for one and two photographers.

The Phase 1 change canonicalised all 14 single-city state + service pages. It was revised: only the 6 with two or more photographers canonicalise to the city page.

**Priority 3: content and supply (no code).** Portfolios for the 21 profiles; original copy for 8 service, 3 state and 5 city pages; links and author on the blog article. This is likely to matter more than the indexing rules.

Search Console: no project for `phonephotography.in` is connected, so the 23 affected URLs have no performance data.

## Expected impact and risks

- Expected: a smaller set of pages with clearer purpose and less self-duplication. No ranking or traffic gain can be predicted from this data.
- Risk: a page set to noindex may already get impressions. Check the 23 URLs in Search Console before release.
- Risk: at current supply, a page can switch between index and noindex as one photographer joins or leaves.
- Risk: the counts cover public pages only. Re-check with database access.
- Risk: thin admin copy would satisfy the "own copy" exception. Write it only where it adds real information.
