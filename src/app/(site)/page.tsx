import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { JsonLd } from "@/components/JsonLd";
import { JoinCta } from "@/components/JoinCta";
import { homeJsonLd } from "@/lib/jsonld";
import { LocationStrip } from "@/components/CityStrip";
import { Faq } from "@/components/Faq";
import { FiltersBar, FiltersFallback } from "@/components/FiltersBar";
import { PackageCard } from "@/components/PackageCard";
import { PageHero } from "@/components/PageHero";
import { PhotographerCard } from "@/components/PhotographerCard";
import { readFilters, type SP } from "@/components/Listing";
import { getBanner, getBranding, getFeaturedPhotographers, getFilterOptions, getHiddenSections, getLinkableServices, getPageEdits, getServiceShowcase, getStatesWithCounts, type Filters } from "@/lib/public";
import type { HomeSectionKey } from "@/lib/home-sections";
import { andList, isFiltered, pageMetadata, shareImage } from "@/lib/seo";

const HERO_TITLE = "Beautiful moments, shot on smartphones.";
const HERO_FALLBACK_H1 = "Smartphone photographers in India";
const HERO_TEXT = "Discover photographers across India and compare packages for weddings, pre-weddings and more.";

export async function generateMetadata({ searchParams }: PageProps<"/">): Promise<Metadata> {
  const [filters, banner, { services }] = await Promise.all([readFilters(searchParams), getBanner(), getFilterOptions()]);
  const list = andList(services.slice(0, 3).map((s) => s.name.toLowerCase()));
  return pageMetadata({
    edits: await getPageEdits("/"),
    path: "/",
    absoluteTitle: true,
    title: "PhonePhotography.in | Find smartphone photographers in India",
    description: `Find smartphone photographers across India. Compare Basic, Standard and Premium packages${list ? ` for ${list}` : ""} and contact them directly.`,
    index: !isFiltered(filters), // ?service=…&city=… variants are filtered duplicates of the homepage
    image: shareImage(banner?.imageUrl),
  });
}

/** Organization + WebSite markup with the admin-managed logo and social links (cached read, part of the shell). */
async function SiteJsonLd() {
  return <JsonLd data={homeJsonLd(await getBranding())} />;
}

// Order: header, banner, filters, one section per service, Browse States,
// Become a Photographer, Browse Services, footer (header/footer come from the site layout).
export default async function Home({ searchParams }: PageProps<"/">) {
  const { h1, text, banner } = await getPageEdits("/");
  // No <Suspense> around the sections: everything they read is cached, so they render straight into the prerendered
  // shell. (Boundaries here were outlined into script-revealed segments that appeared one by one and shifted the page.)
  // Only request data (the filters in ?query) streams, inside the filter bar and the package sections.
  return (
    <>
      <SiteJsonLd />
      {/* The page keeps one h1 even when the admin hides the banner. */}
      <Show k="banner" fallback={<h1 className="container-page heading-page pt-10">{h1 || HERO_FALLBACK_H1}</h1>}><Hero h1={h1} text={text} banner={banner} /></Show>

      <Show k="filters">
        <section id="filters" className="container-page relative z-10 -mt-8 px-4 sm:px-10">
          <Suspense fallback={<FiltersFallback action="/#filters" />}>
            <FiltersBar action="/#filters" searchParams={searchParams} />
          </Suspense>
        </section>
      </Show>

      <Show k="cities"><Cities /></Show>

      {/* Fallback = the unfiltered sections (fully cached, so prerendered). A visit without filters sees no swap and
          the sections below never shift; a filtered visit swaps in the filtered packages. */}
      <Show k="packages"><Suspense fallback={<ServiceSectionList filters={{}} />}><ServiceSections searchParams={searchParams} /></Suspense></Show>

      <Show k="featured"><Featured /></Show>

      <Show k="states"><States /></Show>

      <Show k="join">
        <section className="container-page pt-16"><JoinCta /></section>
      </Show>

      <Show k="services"><Services /></Show>

      <Show k="faq"><Faq /></Show>
    </>
  );
}

/** Renders its children unless the admin switched this homepage section off. */
async function Show({ k, children, fallback = null }: { k: HomeSectionKey; children: ReactNode; fallback?: ReactNode }) {
  return (await getHiddenSections()).has(k) ? fallback : children;
}

async function Hero({ h1, text, banner }: { h1?: string; text?: string; banner?: string }) {
  const b = await getBanner();
  const hero = <PageHero tall imageUrl={banner || b?.imageUrl} alt={b?.heading ?? "PhonePhotography banner"} title={h1 || b?.heading || HERO_TITLE} text={text || b?.description || HERO_TEXT} />;
  const link = b?.linkUrl;
  const internal = !!link && link.startsWith("/") && !link.startsWith("//");
  if (link && internal) return <Link href={link} className="block">{hero}</Link>;
  if (link?.startsWith("https://")) return <a href={link} target="_blank" rel="noopener noreferrer" className="block">{hero}</a>;
  return hero;
}

function Cities() {
  return <LocationStrip className="container-page pt-10" />;
}

// One section per service the admin marked "show on home": 4 packages (1 Basic, 2 Standard, 1 Premium) from different photographers. The filter bar applies to all.
async function ServiceSections({ searchParams }: { searchParams: SP }) {
  const { page, ...f } = await readFilters(searchParams);
  void page;
  return <ServiceSectionList filters={f} />;
}

// No per-section boundaries: every read is cached, and boundaries in the prerendered shell get outlined into
// script-revealed segments that pop in late and shift the page.
async function ServiceSectionList({ filters }: { filters: Filters }) {
  const { services } = await getFilterOptions();
  const shown = filters.service ? services.filter((s) => s.slug === filters.service) : services.filter((s) => s.showOnHome);
  return shown.map((s) => <ServiceSection key={s.slug} name={s.name} slug={s.slug} filters={filters} />);
}

async function ServiceSection({ name, slug, filters }: { name: string; slug: string; filters: Filters }) {
  const items = await getServiceShowcase({ ...filters, service: slug });
  if (!items.length) return null;
  // Unfiltered: the indexable service page. Filtered: the (noindex) search view that keeps the visitor's filters.
  const narrowed = Object.entries({ ...filters, service: undefined, level: undefined }).filter(([, v]) => v) as [string, string][];
  const viewAll = narrowed.length ? `/search?${new URLSearchParams([...narrowed, ["service", slug]])}` : `/services/${slug}`;
  return (
    <section className="container-page pt-12">
      <div className="flex items-end justify-between">
        <h2 className="heading-section">{name} Packages</h2>
        <Link href={viewAll} className="text-sm font-semibold underline" aria-label={`View all ${name.toLowerCase()} packages`}>View all</Link>
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map((k) => <PackageCard key={k.id} pkg={k} />)}</div>
    </section>
  );
}

async function Featured() {
  const items = await getFeaturedPhotographers();
  if (!items.length) return null;
  return (
    <section className="container-page pt-16">
      <h2 className="heading-section">Featured Photographers</h2>
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map((p) => <PhotographerCard key={p.slug} p={p} viewServices />)}</div>
    </section>
  );
}

async function States() {
  const states = await getStatesWithCounts();
  if (!states.length) return null;
  return (
    <section className="container-page pt-16">
      <h2 className="heading-section">Browse States</h2>
      <div className="mt-6 flex flex-wrap justify-center gap-4">
        {states.map((s) => (
          <Link key={s.slug} href={`/phone-photographers/${s.slug}`} className="card group w-[calc(50%-0.5rem)] p-5 transition hover:border-ink sm:w-[calc(33.333%-0.75rem)] lg:w-[calc(20%-0.8rem)]">
            <p className="font-semibold group-hover:text-brand">{s.name}</p>
            <p className="mt-1 text-sm text-muted">{s.cities} {s.cities === 1 ? "city" : "cities"} · {s.photographers} {s.photographers === 1 ? "photographer" : "photographers"}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

async function Services() {
  const services = await getLinkableServices();
  if (!services.length) return null;
  return (
    <section className="container-page pt-16">
      <h2 className="heading-section">Browse Services</h2>
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {services.map((s) => (
          <Link key={s.slug} href={`/services/${s.slug}`} className="card group p-5 transition hover:border-ink">
            <p className="font-semibold group-hover:text-brand">{s.name}</p>
            {s.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{s.description}</p>}
          </Link>
        ))}
      </div>
    </section>
  );
}
