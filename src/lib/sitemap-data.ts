import "server-only";
import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { withAnon } from "@/db/with-anon";

/**
 * Everything the sitemap lists, read-only as `anon` (RLS) with the same predicates the public listing pages use,
 * so a URL is listed exactly when its page would be indexable (>= 1 real approved photographer / published package).
 */
export async function getSitemapData() {
  await connection();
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
    // Approved photographers in an active city + state.
    const places = await tx.execute<{ state: string; city: string }>(sql`
      select distinct st.slug as state, c.slug as city
      from photographers p join cities c on c.id = p.city_id join states st on st.id = p.state_id
      where p.status = 'approved' and c.is_active and st.is_active`);
    // The same, per active service with a published package. `updated`: the latest change to a listed profile or
    // package, i.e. when what the page shows last changed (used as <lastmod>).
    const placeServices = await tx.execute<{ state: string; city: string; service: string; updated: Date }>(sql`
      select st.slug as state, c.slug as city, s.slug as service, max(greatest(p.updated_at, pk.updated_at)) as updated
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
    const states = new Set(places.map((r) => r.state));
    // /phone-photographers/[state]/[x] resolves x as a city first, so a state/service URL whose slug is also a city of
    // that state is not reachable: leave it out instead of listing a duplicate of the city page.
    const allCities = await tx.execute<{ state: string; city: string }>(sql`
      select st.slug as state, c.slug as city from cities c join states st on st.id = c.state_id where c.is_active and st.is_active`);
    const cityKeys = new Set(allCities.map((r) => `${r.state}/${r.city}`));
    const entries = (m: Map<string, Date>, skip?: Set<string>) => [...m].filter(([k]) => !skip?.has(k)).map(([path, updated]) => ({ path, updated }));
    // Places with approved photographers but no published package yet are listed without a date.
    const withDate = (keys: Iterable<string>, m: Map<string, Date>) => [...new Set(keys)].map((path) => ({ path, updated: m.get(path) }));

    // CMS: published pages that allow indexing. Landing pages are listed only while they have results (sitemap.ts).
    const blogPosts = await tx.execute<{ slug: string; updated: Date }>(sql`
      select slug, updated_at as updated from blog_posts where status = 'published' and is_indexable order by published_at desc`);
    const landingPages = await tx.execute<{ slug: string; updated: Date }>(sql`
      select slug, updated_at as updated from landing_pages where status = 'published' and is_indexable order by slug`);

    return {
      blogPosts: blogPosts.map((r) => ({ slug: r.slug, updated: new Date(r.updated) })),
      landingPages: landingPages.map((r) => ({ slug: r.slug, updated: new Date(r.updated) })),
      states: withDate(states, byState),
      cities: withDate(places.map((r) => `${r.state}/${r.city}`), byCity),
      services: entries(byService),
      stateServices: entries(byStateService, cityKeys),
      cityServices: entries(byCityService),
      profiles: profiles.map((r) => ({ slug: r.slug, services: r.services, updated: new Date(r.updated) })),
      latest: [...byService.values()].reduce<Date | undefined>((a, d) => (!a || d > a ? d : a), undefined),
    };
  });
}
