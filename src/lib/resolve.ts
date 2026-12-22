import { and, asc, eq, sql } from "drizzle-orm";
import { cities, services, states } from "@/db/schema";
import type { withAnon } from "@/db/with-anon";

/**
 * Slug resolution shared by the public pages and the Proxy (which needs it before a response starts, so that
 * unknown slugs get a real 404 status). No Next request APIs here: it only needs a transaction from withAnon.
 */
export type Tx = Parameters<Parameters<typeof withAnon>[0]>[0];

/** Admin page columns (banner image, custom H1, hand-written intro) shared by states, cities and services. */
const hero = (t: typeof states | typeof cities | typeof services) => ({ bannerImageUrl: t.bannerImageUrl, heading: t.heading, introText: t.introText });

export async function findLocation(tx: Tx, stateSlug: string, citySlug?: string) {
  const [state] = await tx.select({ id: states.id, slug: states.slug, name: states.name, ...hero(states), description: states.description }).from(states).where(and(eq(states.slug, stateSlug), eq(states.isActive, true))).limit(1);
  if (!state) return null;
  const stateCities = await tx.select({ slug: cities.slug, name: cities.name, ...hero(cities), description: cities.description }).from(cities).where(and(eq(cities.stateId, state.id), eq(cities.isActive, true))).orderBy(asc(cities.sortOrder), asc(cities.name));
  if (!citySlug) return { state, city: null, cities: stateCities };
  const city = stateCities.find((c) => c.slug === citySlug);
  return city ? { state, city, cities: stateCities } : null;
}

export async function findService(tx: Tx, slug: string) {
  const [s] = await tx.select({ slug: services.slug, name: services.name, description: services.description, ...hero(services) }).from(services).where(and(eq(services.slug, slug), eq(services.status, "active"))).limit(1);
  return s ?? null;
}

/**
 * /phone-photographers/[state]/[x]/[y?] => { loc, citySlug, service } or null (404).
 * With two segments the second is a city of the state when one matches, otherwise a service.
 */
export async function findListing(tx: Tx, state: string, second?: string, third?: string) {
  let citySlug = third ? second : undefined;
  let loc = await findLocation(tx, state, citySlug);
  if (!loc) return null;
  let serviceSlug = third;
  if (second && !third) {
    // The state's cities are already loaded: no second lookup to tell a city from a service.
    const city = loc.cities.find((c) => c.slug === second);
    if (city) {
      loc = { ...loc, city };
      citySlug = second;
    } else serviceSlug = second;
  }
  const service = serviceSlug ? await findService(tx, serviceSlug) : null;
  if (serviceSlug && !service) return null;
  return { loc, citySlug, service };
}

/** One round trip for a profile URL: null when no approved photographer has this slug, else the slugs of the active services they have published packages for. */
export async function profileServices(tx: Tx, slug: string) {
  const rows = await tx.execute<{ slug: string | null }>(sql`
    select distinct s.slug from photographers p
    left join packages pk on pk.photographer_id = p.id and pk.status = 'published'
    left join services s on s.id = pk.service_id and s.status = 'active'
    where p.slug = ${slug} and p.status = 'approved'`);
  return rows.length ? rows.flatMap((r) => r.slug ?? []) : null;
}

/** Current slug of an enabled city whose slug was changed by a rename (city_slug_redirects, migration 0072), else null. */
export async function renamedCitySlug(tx: Tx, stateSlug: string, oldSlug: string) {
  const rows = await tx.execute<{ slug: string }>(sql`
    select c.slug from city_slug_redirects r join states s on s.id = r.state_id join cities c on c.id = r.city_id
    where s.slug = ${stateSlug} and r.old_slug = ${oldSlug} and c.is_active and s.is_active limit 1`);
  return rows[0]?.slug ?? null;
}

/** Current slug of an approved photographer whose profile URL was renamed (photographer_slug_redirects, migration 0070), else null. */
export async function renamedProfileSlug(tx: Tx, oldSlug: string) {
  const rows = await tx.execute<{ slug: string }>(sql`
    select p.slug from photographer_slug_redirects r join photographers p on p.id = r.photographer_id
    where r.old_slug = ${oldSlug} and p.status = 'approved' limit 1`);
  return rows[0]?.slug ?? null;
}

/**
 * Top-level paths the app itself owns. A landing page (/<slug>) may not use one: the app route would always win and
 * the page could never be reached. scripts/test-cms.mjs checks this list against the folders in src/app.
 */
export const RESERVED_SLUGS = new Set([
  "about-us", "admin", "api", "apple-icon", "auth", "blog", "contact-us", "earn", "favicon", "llms", "locations", "login", "og", "og-default",
  "photographer", "photographers", "phone-photographers", "privacy-policy", "q-variant", "reviewer", "robots", "search", "services", "sitemap", "terms-and-conditions",
]);

/** Published landing page / blog post exists (RLS + explicit predicate). */
export async function landingRouteExists(tx: Tx, slug: string) {
  const rows = await tx.execute(sql`select 1 from landing_pages where slug = ${slug} and status = 'published' limit 1`);
  return rows.length > 0;
}
export async function blogRouteExists(tx: Tx, slug: string) {
  const rows = await tx.execute(sql`select 1 from blog_posts where slug = ${slug} and status = 'published' limit 1`);
  return rows.length > 0;
}
