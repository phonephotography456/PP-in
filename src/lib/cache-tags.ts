/**
 * Cache tags and the public URLs one content change affects. Pure and import-free (lib/invalidate.ts applies the plan,
 * scripts/test-cache.mjs tests it).
 *
 * Every cached public read carries PUBLIC_TAG (flush everything: branding, master data) plus the narrow tags below, so a
 * change can drop only what it touches:
 *   photographer:<slug>  one profile (profile + service pages, reviews, portfolio)
 *   state:<slug>         listings, counts and coverage of one state
 *   city:<slug>          the same for one city
 *   index                everything that spans all locations: unfiltered lists, filter options, locations, coverage
 *   home                 homepage-only content: banner, sections, featured, location strip, service showcase
 *   blog / blog:<slug>   blog list / one article
 *   landing:<slug>       one CMS landing page
 *   sitemap              sitemap.xml (also carries index and blog, so photographer and article changes reach it)
 */
export const PUBLIC_TAG = "public";
export const INDEX_TAG = "index";
export const HOME_TAG = "home";
export const BLOG_TAG = "blog";
export const SITEMAP_TAG = "sitemap";
export const photographerTag = (slug: string) => `photographer:${slug}`;
export const stateTag = (slug: string) => `state:${slug}`;
export const cityTag = (slug: string) => `city:${slug}`;
export const blogPostTag = (slug: string) => `blog:${slug}`;
export const landingTag = (slug: string) => `landing:${slug}`;

/** Tags a read filtered by location carries: its city, else its state, else the all-locations index. */
export const locationTags = (f: { state?: string; city?: string }) =>
  f.city ? [cityTag(f.city)] : f.state ? [stateTag(f.state)] : [INDEX_TAG];

/** What a photographer's public footprint is: the slugs that decide which pages show them. */
export type PhotographerFootprint = { slug: string; state: string | null; city: string | null; services: string[] };

const P = "/phone-photographers";

/** Tags and URL paths to refresh when this photographer (or one of their packages / images / reviews) changes. */
export function photographerPlan(f: PhotographerFootprint) {
  const tags = [photographerTag(f.slug), INDEX_TAG, HOME_TAG];
  const paths = ["/", P, `${P}/p/${f.slug}`, ...f.services.map((s) => `${P}/p/${f.slug}/${s}`), ...f.services.map((s) => `/services/${s}`)];
  if (f.state) {
    tags.push(stateTag(f.state));
    paths.push(`${P}/${f.state}`);
  }
  if (f.state && f.city) {
    tags.push(cityTag(f.city));
    paths.push(`${P}/${f.state}/${f.city}`, ...f.services.map((s) => `${P}/${f.state}/${f.city}/${s}`));
  }
  return { tags, paths };
}

export const blogPlan = (slugs: string[]) => ({ tags: [BLOG_TAG, ...slugs.map(blogPostTag)], paths: slugs.map((s) => `/blog/${s}`) });
export const landingPlan = (slugs: string[]) => ({ tags: [...slugs.map(landingTag), SITEMAP_TAG], paths: slugs.map((s) => `/${s}`) });
export const homePlan = () => ({ tags: [HOME_TAG], paths: ["/"] });

/**
 * What one successful write changed on the public site: Next cache tags to expire and URL paths to purge from
 * Cloudflare. A write collects it while its transaction runs and calls flush() only after the transaction committed,
 * so a rolled-back write invalidates nothing.
 *
 * A write that records nothing is treated as "unknown" and flushes everything (PUBLIC_TAG): safe by default.
 * A write that touches no public page says so with none().
 */
export class Invalidation {
  readonly tags = new Set<string>();
  readonly paths = new Set<string>();
  everything = false;
  private known = false;

  add(plan: { tags: string[]; paths: string[] }) {
    this.known = true;
    plan.tags.forEach((t) => this.tags.add(t));
    plan.paths.forEach((p) => this.paths.add(p));
    return this;
  }
  /** A photographer's pages (profile, its state / city / service listings, homepage). null = photographer not found: nothing to do. */
  photographer(fp: PhotographerFootprint | null) {
    return fp ? this.add(photographerPlan(fp)) : this.add({ tags: [], paths: [] });
  }
  blog(slugs: string[]) { return this.add(blogPlan(slugs)); }
  landing(slugs: string[]) { return this.add(landingPlan(slugs)); }
  home() { return this.add(homePlan()); }
  /** Site-wide change (branding, master data, locations): every public page. */
  all() { this.known = true; this.everything = true; return this; }
  /** The write changes nothing a visitor can see (contact messages, ...). */
  none() { this.known = true; return this; }

  /** Tags to expire. An unknown write expands to everything. */
  get effective() {
    return this.everything || !this.known ? { everything: true as const, tags: [PUBLIC_TAG], paths: [] as string[] } : { everything: false as const, tags: [...this.tags], paths: [...this.paths] };
  }
}
