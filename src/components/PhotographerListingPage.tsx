import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JsonLd } from "./JsonLd";
import { JoinCta } from "./JoinCta";
import { LocationStrip } from "./CityStrip";
import { PageHero } from "./PageHero";
import { PageContent } from "./PageContent";
import { HowBookingWorks } from "./HowBookingWorks";
import { PageFaqs } from "./FaqSection";
import { LocationFaq } from "./LocationFaq";
import { QuickFacts } from "./QuickFacts";
import { breadcrumbJsonLd, pageNode, placeServiceJsonLd } from "@/lib/jsonld";
import { DefaultResults } from "./DefaultResults";
import { CardGridSkeleton } from "./Skeletons";
import { NO_PARAMS, PackageResults, PhotographerResults, itemListId, type SP } from "./Listing";
import { ServiceFilters } from "./ServiceFilters";
import { PAGE_SIZE, countPhotographers, getCoverage, getFactSheet, getPageContent, getPageEdits, getPageFaqs, resolveListing, searchPackages, } from "@/lib/public";
import { shootSeo } from "@/lib/shoot-seo";
import { filteredFor, type Variant } from "@/lib/query-variant";
import { comboRule, pageInRange, pageMetadata, pagePath, withPage } from "@/lib/seo";

const chip = "rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-ink";

type Params = Promise<{ state: string; segment?: string; service?: string }>;

/**
 * Indexable only when the page lists at least one real approved photographer (and, for later pages, only while
 * they hold results): empty location/service combinations are noindex.
 */
export async function listingMetadata(params: Params, { page, mask }: Variant): Promise<Metadata> {
  const { state, segment, service: third } = await params;
  const found = await resolveListing(state, segment, third);
  if (!found) return { title: "Page not found", robots: { index: false } };
  const { loc, citySlug, service } = found;
  // Service pages list packages, location pages list photographers: paging and indexing follow what is listed.
  const where = { state: loc.state.slug, city: citySlug, service: service?.slug };
  const [total, cov] = await Promise.all([
    service ? searchPackages(where, { limit: 1 }).then((r) => r.total) : countPhotographers(loc.state.slug, citySlug),
    getCoverage(where),
  ]);
  const filtered = filteredFor(service ? "combo" : "location", mask);
  const path = ["/phone-photographers", loc.state.slug, citySlug, service?.slug].filter(Boolean).join("/");
  // Titles name the city only (the breadcrumb carries the state) so they fit in search results.
  const seo = shootSeo({ service: service?.name, place: loc.city?.name ?? loc.state.name, inCity: !!loc.city, page, facts: cov });
  const edits = await getPageEdits(path);
  const eligible = cov.photographers > 0 && !filtered && pageInRange(page, total, PAGE_SIZE);
  const rule = service
    ? comboRule({ inCity: !!citySlug, photographers: cov.photographers, cities: cov.places.length, ownCopy: !!(edits.text || (await getPageContent(path))) })
    : "index";
  const canonical = rule === "city" && eligible ? `/phone-photographers/${loc.state.slug}/${cov.places[0].citySlug}/${service!.slug}` : path;
  return pageMetadata({
    edits,
    page,
    path: pagePath(canonical, page),
    title: withPage(seo.title, page),
    absoluteTitle: true,
    description: seo.description,
    index: eligible && rule !== "noindex",
  });
}

/**
 * Shared body of /phone-photographers/[state], /[state]/[city|service] and /[state]/[city]/[service].
 * Any unknown or inactive slug => 404. `segment` is the raw second segment (city or service), `service` the third.
 */
export function PhotographerListingPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    // No boundary around Body: with generateStaticParams the params are known at build time, so the heading and intro
    // render straight into the shell. (A boundary here gets outlined into a script-revealed segment, delaying LCP.)
    <Body params={params} searchParams={searchParams} />
  );
}

async function Body({ params, searchParams }: { params: Params; searchParams: SP }) {
  const { state, segment: second, service: third } = await params;
  // /phone-photographers/[state]/[x]: x is a city of this state, otherwise a service. Unknown or inactive slug => 404.
  const found = await resolveListing(state, second, third);
  if (!found) notFound();
  const { loc, citySlug, service } = found;
  // Coverage of this exact page, and of the place without the service (for "other services here" links).
  // The fact sheet is the one QuickFacts reads (same filters): one cached read feeds the card and the Service markup.
  const [cov, placeCov, facts] = await Promise.all([
    getCoverage({ state: loc.state.slug, city: citySlug, service: service?.slug }),
    service ? getCoverage({ state: loc.state.slug, city: citySlug }) : null,
    getFactSheet({ state: loc.state.slug, city: citySlug, service: service?.slug }),
  ]);

  const base = `/phone-photographers/${loc.state.slug}`;
  const placePath = citySlug ? `${base}/${citySlug}` : base;
  const here = service ? `${placePath}/${service.slug}` : placePath;
  const place = loc.city ? `${loc.city.name}, ${loc.state.name}` : loc.state.name;
  const placeName = loc.city?.name ?? loc.state.name;
  // Admin page hero. State/city pages use their own banner, H1 and description; combined pages (with a service)
  // keep the auto H1 and reuse the place's banner, else the service's.
  const own = loc.city ?? loc.state;
  const edits = await getPageEdits(here);
  const banner = edits.banner || own.bannerImageUrl || service?.bannerImageUrl || null;
  const seo = shootSeo({ service: service?.name, place: placeName, inCity: !!loc.city, facts: cov });
  // Hand-written intro saved on the state or city (location pages only): shown below the listings, as before.
  const written = !service ? own.introText : null;
  const h1 = edits.h1 || (!service && own.heading) || seo.h1;
  const text = edits.text || edits.description || seo.description;
  const where = { state: loc.state.slug, city: citySlug, service: service?.slug };
  // Links only go to pages that have listings. A state-level service URL whose slug is also a city of the state
  // resolves to the city page, so it is never linked.
  const cityKeys = new Set(loc.cities.map((c) => c.slug));
  const otherServices = (placeCov ?? cov).services.filter((s) => s.slug !== service?.slug && (citySlug || !cityKeys.has(s.slug)));

  // City and other-service links: above the photographers on location pages, below the packages on service pages.
  const browse = (
    <>
      {!loc.city && cov.places.length > 0 && (
        <section className="mt-6">
          <h2 className="text-base font-bold">{service ? `${service.name} photographers by city` : `Cities in ${loc.state.name}`}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {cov.places.map((c) => (
              <li key={c.citySlug}><Link href={`${base}/${c.citySlug}${service ? `/${service.slug}` : ""}`} className={chip}>{c.cityName} ({c.photographers})</Link></li>
            ))}
          </ul>
        </section>
      )}

      {otherServices.length > 0 && (
        <section className="mt-6">
          <h2 className="text-base font-bold">{service ? `Other services in ${placeName}` : `Services in ${placeName}`}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {otherServices.map((s) => <li key={s.slug}><Link href={`${placePath}/${s.slug}`} className={chip}>{s.name}</Link></li>)}
          </ul>
        </section>
      )}
    </>
  );

  const crumbs = [
    { name: "Photographers", path: "/phone-photographers" },
    { name: loc.state.name, path: base },
    ...(loc.city ? [{ name: loc.city.name, path: placePath }] : []),
    ...(service ? [{ name: service.name, path: here }] : []),
  ];
  return (
    <>
      {banner && <PageHero imageUrl={banner} alt={h1} title={h1} text={text} />}
      <div className={`container-page ${banner ? "pb-8 pt-2" : "py-8"}`}>
        <JsonLd data={{ "@graph": [breadcrumbJsonLd(crumbs), ...(service && facts ? [placeServiceJsonLd({ name: h1, serviceType: service.name, path: here, city: loc.city?.name, state: loc.state.name, from: facts.from, to: facts.to, packages: facts.packages })] : [{ ...pageNode({ type: "CollectionPage", name: h1, description: text, path: here }), mainEntity: { "@id": itemListId(here) } }])] }} />
        {!banner && <h1 className="heading-page">{h1}</h1>}
        {!banner && <p data-under-h1 className="mt-2 text-muted">{text}</p>}
        <LocationStrip className="mt-6" />

        {service ? (
          <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
            <ServiceFilters path={here} page={{ service: service.slug, state: loc.state.slug, city: citySlug ?? "" }} searchParams={searchParams} />
            <section className="min-w-0">
              <h2 className="sr-only">{service.name} packages in {place}</h2>
              <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton inline />}><PackageResults inline basePath={here} force={where} searchParams={NO_PARAMS} /></DefaultResults>}>
                <PackageResults inline basePath={here} force={where} searchParams={searchParams} />
              </Suspense>
            </section>
          </div>
        ) : (
          <div className="mt-8 grid gap-8 lg:grid-cols-[260px_1fr]">
            <ServiceFilters byCategory path={here} page={{ service: "", state: loc.state.slug, city: citySlug ?? "" }} searchParams={searchParams} />
            <section className="min-w-0">
            <h2 className="sr-only">Photographers in {place}</h2>
            {/* Own boundary: ?page= is request data, so only the grid streams. Skeleton fallback, not a prerendered copy of the grid: the cards then appear once in the HTML (no duplicate cards/images for crawlers). */}
            <Suspense fallback={<CardGridSkeleton />}>
              <PhotographerResults filters={where} searchParams={searchParams} basePath={here} />
            </Suspense>
            </section>
          </div>
        )}

        <HowBookingWorks delivery={facts.deliveryDays} />

        {written && <p className="mt-8 whitespace-pre-line text-muted">{written}</p>}
        <PageContent path={here} aside={<QuickFacts service={service?.name} place={place} filters={where} />} />

        {service ? <PageFaqs path={here} /> : <LocationFaq place={placeName} facts={facts} cov={cov} extra={await getPageFaqs(here)} />}

        {browse}

        {(service || loc.city) && (
          <p className="mt-8 text-sm text-muted">
            {service && <>See all <Link href={`/services/${service.slug}`} className="font-semibold underline">{service.name.toLowerCase()} packages across India</Link>. </>}
            {loc.city && <>Browse <Link href={base} className="font-semibold underline">all photographers in {loc.state.name}</Link>.</>}
          </p>
        )}

        {/* Breadcrumb sits below the listings; the hero carries the page's own heading and text. */}
        <nav aria-label="Breadcrumb" className="mt-12 text-sm text-muted">
          <Link href="/phone-photographers" className="hover:underline">Photographers</Link> / <Link href={base} className="hover:underline">{loc.state.name}</Link>
          {loc.city && <> / <Link href={placePath} className="hover:underline">{loc.city.name}</Link></>}
          {service && <> / {service.name}</>}
        </nav>
        <div className="mt-12"><JoinCta /></div>
      </div>
    </>
  );
}
