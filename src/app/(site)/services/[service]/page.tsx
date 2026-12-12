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
import { FiltersBar, FiltersFallback } from "@/components/FiltersBar";
import { NO_PARAMS, PackageResults, readFilters } from "@/components/Listing";
import { inr } from "@/lib/format";
import { breadcrumbJsonLd } from "@/lib/jsonld";
import { PAGE_SIZE, getCoverage, getPageEdits, resolveService, searchPackages } from "@/lib/public";
import { andList, isFiltered, pageInRange, pageMetadata, pagePath, plural, shareImage, withPage } from "@/lib/seo";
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
  const from = items[0]?.offerPrice;
  const intro = s.description ? `${s.description} ` : "";
  return pageMetadata({
    edits: await getPageEdits(`/services/${s.slug}`),
    page,
    path: pagePath(`/services/${s.slug}`, page),
    title: withPage(`${s.name} photographers in India`, page),
    description: total
      ? `${intro}Compare ${total} ${s.name.toLowerCase()} ${total === 1 ? "package" : "packages"} shot on smartphones${from ? `, from ${inr(from)}` : ""}.`
      : `${intro}${s.name} packages shot on smartphones.`,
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
  const cov = await getCoverage({ service: s.slug });
  const lower = s.name.toLowerCase();
  const crumbs = [{ name: "Services", path: "/services" }, { name: s.name, path }];
  const h1 = (await getPageEdits(path)).h1 || s.heading || `${s.name} photographers`;

  return (
    <>
      {s.bannerImageUrl && <PageHero imageUrl={s.bannerImageUrl} alt={h1} title={h1} text={s.description} />}
      <div className={`container-page ${s.bannerImageUrl ? "pb-8 pt-2" : "py-8"}`}>
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        {!s.bannerImageUrl && <h1 className="heading-page">{h1}</h1>}
        {!s.bannerImageUrl && s.description && <p className="mt-2 max-w-3xl text-muted">{s.description}</p>}

        <LocationStrip className="mt-6" />

        <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-bold">Filters</h2>
                <Link href={path} className="text-sm font-semibold underline">Reset</Link>
              </div>
              <Suspense fallback={<FiltersFallback vertical action={path} fixedService={s.slug} />}>
                <FiltersBar vertical action={path} fixedService={s.slug} searchParams={searchParams} />
              </Suspense>
            </div>
          </aside>

          <div className="min-w-0">
            {/* Fallback = the default list from the cache, so it is in the first HTML; the request-time render swaps in filtered results. */}
            <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton inline />}><PackageResults inline basePath={path} force={{ service: s.slug }} searchParams={NO_PARAMS} /></DefaultResults>}>
              <PackageResults inline basePath={path} force={{ service: s.slug }} searchParams={searchParams} />
            </Suspense>
          </div>
        </div>

        {/* Breadcrumb + factual intro sit below the listings; the hero carries the page's own heading and text. */}
        <nav aria-label="Breadcrumb" className="mt-12 text-sm text-muted">
          <Link href="/services" className="hover:underline">Services</Link> / {s.name}
        </nav>
        <p className="mt-2 whitespace-pre-line text-muted">
          {s.introText || (cov.photographers
            ? `${plural(cov.photographers, "approved smartphone photographer")} ${cov.photographers === 1 ? "offers" : "offer"} ${lower} packages in ${andList(cov.places.map((c) => c.cityName))}${cov.from ? `, starting from ${inr(cov.from)}` : ""}. Filter by city, phone and budget, then open a package to see the photographer's full portfolio.`
            : `No ${lower} packages are published yet. Check back soon, or browse other services.`)}
        </p>
        <div className="mt-12"><JoinCta /></div>
      </div>
    </>
  );
}
