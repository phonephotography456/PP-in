import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPageView } from "@/components/CmsViews";
import { getLandingPage } from "@/lib/public";
import { CLEAN } from "@/lib/query-variant";
import { landingMetadata } from "@/lib/route-metadata";
import { staticParams } from "@/lib/sitemap-data";

// CMS landing pages at /<slug>. App routes always win over this one, so admin slugs are checked against
// RESERVED_SLUGS (lib/resolve.ts) and unknown slugs get a real 404 from the Proxy.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.landingPages.map((p) => ({ slug: p.slug })), { slug: "_" });

// Metadata takes no searchParams, so it is prerendered into <head>. ?page=N and filtered URLs are served by /q-variant/<v> (proxy.ts).
export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  return landingMetadata((await params).slug, CLEAN);
}

export default async function LandingPageRoute({ params, searchParams }: PageProps<"/[slug]">) {
  const { slug } = await params;
  const lp = await getLandingPage(slug);
  if (!lp) notFound();
  return <LandingPageView lp={lp} path={`/${lp.slug}`} searchParams={searchParams} />;
}
