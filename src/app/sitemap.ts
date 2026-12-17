import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { CACHE_LIFE } from "@/lib/cache-life";
import { BLOG_TAG, INDEX_TAG, PUBLIC_TAG, SITEMAP_TAG } from "@/lib/cache-tags";
import { countLandingResults, getLandingPage } from "@/lib/public";
import { getSitemapData } from "@/lib/sitemap-data";
import { canonicalUrl } from "@/lib/site";

// Static, indexable public pages. /search and every auth, panel and admin route are deliberately absent.
const STATIC = ["/earn", "/about-us", "/contact-us", "/privacy-policy", "/terms-and-conditions"];
// Hub pages: their content is the listings, so they change whenever any listing does. Without any listing they are
// noindex (empty), so they are left out.
const HUBS = ["/phone-photographers", "/services", "/locations"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection(); // never baked into the build
  return entries();
}

/** Built once and reused until a public write expires one of these tags (lib/invalidate.ts), at most an hour. */
async function entries(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife(CACHE_LIFE.public);
  cacheTag(PUBLIC_TAG, INDEX_TAG, BLOG_TAG, SITEMAP_TAG);
  const d = await getSitemapData();
  const entries: MetadataRoute.Sitemap = [
    { url: canonicalUrl("/"), lastModified: d.latest },
    ...(d.services.length ? HUBS.map((p) => ({ url: canonicalUrl(p), lastModified: d.latest })) : []),
    ...STATIC.map((p) => ({ url: canonicalUrl(p) })),
    ...d.services.map((s) => ({ url: canonicalUrl(`/services/${s.path}`), lastModified: s.updated })),
    ...[...d.states, ...d.cities, ...[...d.stateServices, ...d.cityServices].filter((x) => x.listed)].map((x) => ({ url: canonicalUrl(`/phone-photographers/${x.path}`), lastModified: x.updated })),
    ...d.profiles.map((p) => ({ url: canonicalUrl(`/phone-photographers/p/${p.slug}`), lastModified: p.updated })),
    ...(d.blogPosts.length ? [{ url: canonicalUrl("/blog"), lastModified: new Date(Math.max(...d.blogPosts.map((p) => p.updated.getTime()))) }] : []),
    ...d.blogPosts.map((p) => ({ url: canonicalUrl(`/blog/${p.slug}`), lastModified: p.updated })),
    ...(await landingEntries(d.landingPages)),
  ];
  return [...new Map(entries.map((e) => [e.url, e])).values()]; // de-duplicate by canonical URL
}

/** Landing pages with at least one eligible package right now (an empty landing page is noindex, so not listed). */
async function landingEntries(pages: { slug: string; updated: Date }[]): Promise<MetadataRoute.Sitemap> {
  const live = await Promise.all(pages.map(async (p) => {
    const lp = await getLandingPage(p.slug);
    return lp && (await countLandingResults(lp.filters)) > 0 ? [{ url: canonicalUrl(`/${p.slug}`), lastModified: p.updated }] : [];
  }));
  return live.flat();
}
