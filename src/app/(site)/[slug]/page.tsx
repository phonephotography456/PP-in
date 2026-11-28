import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPageView } from "@/components/CmsViews";
import { readFilters } from "@/components/Listing";
import { PAGE_SIZE, countLandingResults, getLandingPage } from "@/lib/public";
import { docText, sanitizeDoc } from "@/lib/rich-text";
import { clip, isFiltered, pageInRange, pageMetadata, pagePath, shareImage, withPage } from "@/lib/seo";
import { staticParams } from "@/lib/sitemap-data";

// CMS landing pages at /<slug>. App routes always win over this one, so admin slugs are checked against
// RESERVED_SLUGS (lib/resolve.ts) and unknown slugs get a real 404 from the Proxy.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.landingPages.map((p) => ({ slug: p.slug })), { slug: "_" });

export async function generateMetadata({ params, searchParams }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const lp = await getLandingPage(slug);
  if (!lp) return { title: "Page not found", robots: { index: false } };
  const { page, ...f } = await readFilters(searchParams);
  const total = await countLandingResults(lp.filters);
  return pageMetadata({
    path: pagePath(`/${lp.slug}`, page),
    title: withPage(lp.seoTitle || lp.bannerHeading || lp.name, page),
    description: lp.metaDescription || lp.bannerSubtitle || clip(docText(sanitizeDoc(lp.content))) || lp.name,
    // Never index an empty page, a visitor-filtered view, or a page past the last one.
    index: lp.isIndexable && total > 0 && !isFiltered(f) && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(lp.bannerImageUrl),
  });
}

export default async function LandingPageRoute({ params, searchParams }: PageProps<"/[slug]">) {
  const { slug } = await params;
  const lp = await getLandingPage(slug);
  if (!lp) notFound();
  return <LandingPageView lp={lp} path={`/${lp.slug}`} searchParams={searchParams} />;
}
