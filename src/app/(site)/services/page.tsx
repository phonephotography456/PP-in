import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { PageHero } from "@/components/PageHero";
import { pageJsonLd } from "@/lib/jsonld";
import Link from "next/link";
import { Suspense } from "react";
import { Empty } from "@/components/Listing";
import { inr } from "@/lib/format";
import { getCoverage, getLinkableServices, getPageEdits } from "@/lib/public";
import { andList, pageMetadata, plural } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const cov = await getCoverage({});
  return pageMetadata({
    edits: await getPageEdits("/services"),
    path: "/services",
    title: "Smartphone photography services in India",
    description: cov.services.length
      ? `Browse smartphone photography services in India: ${andList(cov.services.slice(0, 4).map((s) => s.name.toLowerCase()))}. Compare packages and prices from approved photographers.`
      : "Browse smartphone photography services in India and compare packages from approved photographers.",
    index: cov.services.length > 0,
  });
}

export default async function ServicesPage() {
  const { h1, text: custom, banner } = await getPageEdits("/services");
  const title = h1 || "Smartphone photography services";
  const text = custom || "Choose a service to compare Basic, Standard and Premium packages from smartphone photographers, then contact them directly.";
  return (
    <>
    <JsonLd data={pageJsonLd({ type: "CollectionPage", name: title, description: text, path: "/services" })} />
    {banner && <PageHero imageUrl={banner} alt={title} title={title} text={text} />}
    <section className={`container-page ${banner ? "pb-8 pt-2" : "py-8"}`}>
      {!banner && <h1 className="heading-page">{title}</h1>}
      {!banner && <p data-under-h1 className="mt-2 text-muted">{text}</p>}
      <Suspense fallback={<p className="mt-8 text-sm text-muted">Loading services…</p>}>
        <ServiceList />
      </Suspense>
    </section>
    </>
  );
}

async function ServiceList() {
  const [services, cov] = await Promise.all([getLinkableServices(), getCoverage({})]);
  if (!services.length) return <div className="mt-8"><Empty title="No services yet" hint="Services will appear here once they are added." /></div>;
  const stats = new Map(cov.services.map((s) => [s.slug, s]));
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {services.map((s) => {
        const x = stats.get(s.slug);
        return (
          <Link key={s.slug} href={`/services/${s.slug}`} className="card group p-5 transition hover:border-ink">
            <h2 className="font-semibold group-hover:text-brand">{s.name}</h2>
            {s.description && <p className="mt-1 line-clamp-3 text-sm text-muted">{s.description}</p>}
            <p className="mt-3 text-sm font-medium">
              {x && `${plural(x.photographers, "photographer")} · from ${inr(x.from)}`}
            </p>
          </Link>
        );
      })}
    </div>
  );
}
