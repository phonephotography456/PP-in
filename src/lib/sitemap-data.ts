import "server-only";
import { sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { CACHE_LIFE } from "./cache-life";
import { INDEX_TAG, PUBLIC_TAG } from "./cache-tags";
import { withAnon } from "@/db/with-anon";
import { comboRule } from "./seo";

/**
 * Everything the sitemap lists, read-only as `anon` (RLS) with the same predicates the public listing pages use,
 * so a URL is listed exactly when its page would be indexable (>= 1 real approved photographer / published package).
 */
export async function getSitemapData() {
  "use cache";
  cacheLife(CACHE_LIFE.public);
  cacheTag(PUBLIC_TAG, INDEX_TAG);
  return readSitemapData();
}

/**
 * Build-time sample params for the public dynamic routes: the same indexable URLs the sitemap lists, capped so a large
 * catalogue does not slow the build. These pages get a prerendered shell (heading, banner, intro); any other valid
 * slug still renders on first request. Cache Components requires at least one entry, so an empty catalogue yields
 * a placeholder that the route answers with 404.
 */
export async function staticParams<K extends string>(pick: (d: Awaited<ReturnType<typeof readSitemapData>>) => Record<K, string>[], placeholder: Record<K, string>) {
  const list = pick(await readSitemapData()).slice(0, 200);
  return list.length ? list : [placeholder];
}

function readSitemapData() {
  return withAnon(async (tx) => {
    // Approved photographers in an active city + state, per active service with a published package. `updated`: the latest change to a listed profile or
    // package, i.e. when what the page shows last changed (used as <lastmod>).
    const placeServices = await tx.execute<{ state: string; city: string; service: string; photographers: number; updated: Date }>(sql`
      select st.slug as state, c.slug as city, s.slug as service, count(distinct p.id)::int as photographers, max(greatest(p.updated_at, pk.updated_at)) as updated
      from packages pk join photographers p on p.id = pk.photographer_id join services s on s.id = pk.service_id
        join cities c on c.id = p.city_id join states st on st.id = p.state_id
      where pk.status = 'published' and p.status = 'approved' and s.status = 'active' and c.is_active and st.is_active
      group by st.slug, c.slug, s.slug`);
    // Approved photographers' pages for each active service they have published packages for. A profile is only
    // indexable (and listed) when it has at least one of those, so profile URLs come from the same rows.
    const profiles = await tx.execute<{ slug: string; services: string[]; updated: Date }>(sql`
      select p.slug, array_agg(distinct s.slug) as services, max(greatest(p.updated_at, pk.updated_at)) as updated
      from packages pk join photographers p on p.id = pk.photographer_id join services s on s.id = pk.service_id
      where pk.status = 'published' and p.status = 'approved' and s.status = 'active'
      group by p.slug`);

    // Latest `updated` per key over the placeServices rows.
    const latest = (key: (r: (typeof placeServices)[number]) => string) => {
      const m = new Map<string, Date>();
      for (const r of placeServices) {
        const k = key(r), d = new Date(r.updated);
        if (!m.has(k) || d > m.get(k)!) m.set(k, d);
      }
      return m;
    };
    const byService = latest((r) => r.service), byState = latest((r) => r.state), byCity = latest((r) => `${r.state}/${r.city}`);
    const byStateService = latest((r) => `${r.state}/${r.service}`), byCityService = latest((r) => `${r.state}/${r.city}/${r.service}`);
        // /phone-photographers/[state]/[x] resolves x as a city first, so a state/service URL whose slug is also a city of
    // that state is not reachable: leave it out instead of listing a duplicate of the city page.
    const allCities = await tx.execute<{ state: string; city: string }>(sql`
      select st.slug as state, c.slug as city from cities c join states st on st.id = c.state_id where c.is_active and st.is_active`);
    const cityKeys = new Set(allCities.map((r) => `${r.state}/${r.city}`));
    const entries = (m: Map<string, Date>, skip?: Set<string>) => [...m].filter(([k]) => !skip?.has(k)).map(([path, updated]) => ({ path, updated }));

    // Location + service pages with admin-written copy (intro text or page content), keyed by the path after /phone-photographers/.
    const ownCopy = await tx.execute<{ path: string }>(sql`
      select regexp_replace(key, '^(page|content):/phone-photographers/', '') as path from site_settings
      where case when key like 'page:/phone-photographers/%' then coalesce(value::jsonb ->> 'text', '') <> '' else key like 'content:/phone-photographers/%' end`);
    const owned = new Set(ownCopy.map((r) => r.path));
    // placeServices has one row per state + city + service, and a photographer is in one city: sums are distinct counts.
    const supply = new Map<string, { photographers: number; cities: number }>();
    for (const r of placeServices) {
      const k = `${r.state}/${r.service}`, v = supply.get(k) ?? { photographers: 0, cities: 0 };
      supply.set(k, { photographers: v.photographers + r.photographers, cities: v.cities + 1 });
      supply.set(`${r.state}/${r.city}/${r.service}`, { photographers: r.photographers, cities: 1 });
    }
    // `listed`: only pages that are indexable and self-canonical go in the sitemap (same rule as listingMetadata).
    const combos = (m: Map<string, Date>, inCity: boolean, skip?: Set<string>) =>
      entries(m, skip).map((e) => ({ ...e, listed: comboRule({ inCity, ...supply.get(e.path)!, ownCopy: owned.has(e.path) }) === "index" }));

    // CMS: published pages that allow indexing. Landing pages are listed only while they have results (sitemap.ts).
    const blogPosts = await tx.execute<{ slug: string; updated: Date }>(sql`
      select slug, updated_at as updated from blog_posts where status = 'published' and is_indexable order by published_at desc`);
    const landingPages = await tx.execute<{ slug: string; updated: Date }>(sql`
      select slug, updated_at as updated from landing_pages where status = 'published' and is_indexable order by slug`);

    return {
      blogPosts: blogPosts.map((r) => ({ slug: r.slug, updated: new Date(r.updated) })),
      landingPages: landingPages.map((r) => ({ slug: r.slug, updated: new Date(r.updated) })),
      states: entries(byState),
      cities: entries(byCity),
      services: entries(byService),
      stateServices: combos(byStateService, false, cityKeys),
      cityServices: combos(byCityService, true),
      profiles: profiles.map((r) => ({ slug: r.slug, services: r.services, updated: new Date(r.updated) })),
      latest: [...byService.values()].reduce<Date | undefined>((a, d) => (!a || d > a ? d : a), undefined),
    };
  });
}
