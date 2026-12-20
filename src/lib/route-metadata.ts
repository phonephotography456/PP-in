import type { Metadata } from "next";
import { PAGE_SIZE, countLandingResults, countPhotographers, getBanner, getBlogPosts, getCoverage, getFilterOptions, getLandingPage, getPageEdits, resolveService, searchPackages } from "@/lib/public";
import { filteredFor, type Variant } from "@/lib/query-variant";
import { docText, sanitizeDoc } from "@/lib/rich-text";
import { andList, clip, pageInRange, pageMetadata, pagePath, shareImage, withPage } from "@/lib/seo";
import { shootSeo } from "@/lib/shoot-seo";

/**
 * Metadata of the public routes that page through or filter a listing. Each takes the Variant of the URL (its page and
 * which filter keys it carries) instead of reading `searchParams`: the clean route passes CLEAN, /q-variant/<v> passes
 * what the Proxy encoded. Same rules as before; only where they get their input changed, so they stay in <head>.
 */

export async function homeMetadata({ mask }: Variant): Promise<Metadata> {
  const [banner, { services }] = await Promise.all([getBanner(), getFilterOptions()]);
  const list = andList(services.slice(0, 3).map((s) => s.name.toLowerCase()));
  return pageMetadata({
    edits: await getPageEdits("/"),
    path: "/",
    absoluteTitle: true,
    title: "PhonePhotography.in | Find smartphone photographers in India",
    description: `Find smartphone photographers across India. Compare Basic, Standard and Premium packages${list ? ` for ${list}` : ""} and contact them directly.`,
    index: !filteredFor("home", mask), // ?service=…&city=… variants are filtered duplicates of the homepage
    image: shareImage(banner?.imageUrl),
  });
}

export const BLOG_TITLE = "Smartphone photography blog";
export const BLOG_DESCRIPTION = "Tips, guides and ideas for booking a smartphone photographer in India.";

export async function blogMetadata({ page }: Variant) {
  // Page 1's read for every page: its arguments never change, so it is already cached when a new ?page=N variant is first
  // rendered. A read keyed by `page` would be cold then, and cold metadata streams into <body> instead of <head>. The total
  // is the same for every page; only the share image of ?page=N (the first post of page N) becomes the first post of page 1.
  const { items, total } = await getBlogPosts(1);
  return pageMetadata({
    edits: await getPageEdits("/blog"),
    page,
    path: pagePath("/blog", page),
    title: withPage(BLOG_TITLE, page),
    description: BLOG_DESCRIPTION,
    index: total > 0 && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(items[0]?.image),
  });
}

export async function photographersMetadata({ page }: Variant): Promise<Metadata> {
  const [total, cov] = await Promise.all([countPhotographers(), getCoverage({})]);
  return pageMetadata({
    edits: await getPageEdits("/phone-photographers"),
    page,
    path: pagePath("/phone-photographers", page),
    title: withPage("Browse smartphone photographers in India", page),
    description: `Browse ${total} approved smartphone ${total === 1 ? "photographer" : "photographers"} across India. Compare packages and prices, then contact them directly.`,
    index: cov.photographers > 0 && pageInRange(page, total, PAGE_SIZE),
  });
}

export async function serviceMetadata(service: string, { page, mask }: Variant): Promise<Metadata> {
  const s = await resolveService(service);
  if (!s) return { title: "Page not found", robots: { index: false } };
  const { items, total } = await searchPackages({ service: s.slug }, { limit: 1 });
  const seo = shootSeo({ service: s.name, page, facts: await getCoverage({ service: s.slug }) });
  return pageMetadata({
    edits: await getPageEdits(`/services/${s.slug}`),
    page,
    path: pagePath(`/services/${s.slug}`, page),
    title: withPage(seo.title, page),
    absoluteTitle: true,
    description: seo.description,
    index: total > 0 && !filteredFor("service", mask) && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(items[0]?.image),
  });
}

export async function landingMetadata(slug: string, { page, mask }: Variant): Promise<Metadata> {
  const lp = await getLandingPage(slug);
  if (!lp) return { title: "Page not found", robots: { index: false } };
  const total = await countLandingResults(lp.filters);
  return pageMetadata({
    path: pagePath(`/${lp.slug}`, page),
    title: withPage(lp.seoTitle || lp.bannerHeading || lp.name, page),
    description: lp.metaDescription || lp.bannerSubtitle || clip(docText(sanitizeDoc(lp.content))) || lp.name,
    // Never index an empty page, a visitor-filtered view, or a page past the last one.
    index: lp.isIndexable && total > 0 && !filteredFor("landing", mask) && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(lp.bannerImageUrl),
  });
}
