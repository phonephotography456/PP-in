import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LocationStrip } from "@/components/CityStrip";
import { JsonLd } from "@/components/JsonLd";
import { JoinCta } from "@/components/JoinCta";
import { DefaultResults } from "@/components/DefaultResults";
import { CardGridSkeleton } from "@/components/Skeletons";
import { PageHero } from "@/components/PageHero";
import { PageContent } from "@/components/PageContent";
import { QuickFacts } from "@/components/QuickFacts";
import { ServiceFilters } from "@/components/ServiceFilters";
import { NO_PARAMS, PackageResults, readFilters } from "@/components/Listing";
import { breadcrumbJsonLd } from "@/lib/jsonld";
import { PAGE_SIZE, getCoverage, getPageEdits, resolveService, searchPackages } from "@/lib/public";
import { isFiltered, pageInRange, pageMetadata, pagePath, shareImage, withPage } from "@/lib/seo";
import { shootSeo } from "@/lib/shoot-seo";
import { staticParams } from "@/lib/sitemap-data";

// Slugs not prerendered at build (added later) render on their first request (then cached like the rest); the
// heading is not wrapped in <Suspense> so prerendered pages paint it with the shell. `instant = false` allows that.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.services.map((s) => ({ service: s.path })), { service: "_" });

export async function generateMetadata({ params, searchParams }: PageProps<"/services/[service]">): Promise<Metadata> {
  const { service } = await params;
  const s = await resolveService(service);
  if (!s) return { title: "Page not found", robots: { index: false } };
  const { page, ...f } = await readFilters(searchParams);
  const { items, total } = await searchPackages({ service: s.slug }, { limit: 1 });
  const seo = shootSeo({ service: s.name, page, facts: await getCoverage({ service: s.slug }) });
  return pageMetadata({
    edits: await getPageEdits(`/services/${s.slug}`),
    page,
    path: pagePath(`/services/${s.slug}`, page),
    title: withPage(seo.title, page),
    absoluteTitle: true,
    description: seo.description,
    index: total > 0 && !isFiltered({ ...f, service: undefined }) && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(items[0]?.image),
  });
}

export default function ServicePage({ params, searchParams }: PageProps<"/services/[service]">) {
  return (
    // No boundary around Body: params are static (generateStaticParams), so heading and intro are part of the shell.
    <Body params={params} searchParams={searchParams} />
  );
}

async function Body({ params, searchParams }: Pick<PageProps<"/services/[service]">, "params" | "searchParams">) {
  const { service } = await params;
  const s = await resolveService(service);
  if (!s) notFound();
  const path = `/services/${s.slug}`;
  const crumbs = [{ name: "Services", path: "/services" }, { name: s.name, path }];
  const edits = await getPageEdits(path);
  const seo = shootSeo({ service: s.name, facts: await getCoverage({ service: s.slug }) });
  const h1 = edits.h1 || s.heading || seo.h1;
  const text = edits.text || edits.description || seo.description;

  return (
    <>
      {s.bannerImageUrl && <PageHero imageUrl={s.bannerImageUrl} alt={h1} title={h1} text={text} />}
      <div className={`container-page ${s.bannerImageUrl ? "pb-8 pt-2" : "py-8"}`}>
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        {!s.bannerImageUrl && <h1 className="heading-page">{h1}</h1>}
        {!s.bannerImageUrl && <p data-under-h1 className="mt-2 max-w-3xl text-muted">{text}</p>}

        <LocationStrip className="mt-6" />

        <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
          <ServiceFilters path={path} page={{ service: s.slug }} searchParams={searchParams} />

          <div className="min-w-0">
            {/* Fallback = the default list from the cache, so it is in the first HTML; the request-time render swaps in filtered results. */}
            <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton inline />}><PackageResults inline basePath={path} force={{ service: s.slug }} searchParams={NO_PARAMS} /></DefaultResults>}>
              <PackageResults inline basePath={path} force={{ service: s.slug }} searchParams={searchParams} />
            </Suspense>
          </div>
        </div>

        {s.introText && <p className="mt-8 whitespace-pre-line text-muted">{s.introText}</p>}
        <PageContent path={path} aside={<QuickFacts service={s.name} filters={{ service: s.slug }} />} />

        {/* Breadcrumb sits below the listings; the hero carries the page's own heading and text. */}
        <nav aria-label="Breadcrumb" className="mt-12 text-sm text-muted">
          <Link href="/services" className="hover:underline">Services</Link> / {s.name}
        </nav>
        <div className="mt-12"><JoinCta /></div>
      </div>
    </>
  );
}
