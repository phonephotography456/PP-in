import type { Metadata } from "next";
import { PageHero } from "@/components/PageHero";
import { Suspense } from "react";
import { DefaultResults } from "@/components/DefaultResults";
import { CardGridSkeleton } from "@/components/Skeletons";
import { NO_PARAMS, PhotographerResults, readFilters } from "@/components/Listing";
import { PAGE_SIZE, countPhotographers, getCoverage, getPageEdits } from "@/lib/public";
import { pageInRange, pageMetadata, pagePath, withPage } from "@/lib/seo";

export async function generateMetadata({ searchParams }: PageProps<"/phone-photographers">): Promise<Metadata> {
  const [{ page }, total, cov] = await Promise.all([readFilters(searchParams), countPhotographers(), getCoverage({})]);
  return pageMetadata({
    edits: await getPageEdits("/phone-photographers"),
    page,
    path: pagePath("/phone-photographers", page),
    title: withPage("Browse smartphone photographers in India", page),
    description: `Browse ${total} approved smartphone ${total === 1 ? "photographer" : "photographers"} across India. Compare packages and prices, then contact them directly.`,
    index: cov.photographers > 0 && pageInRange(page, total, PAGE_SIZE),
  });
}

export default async function PhotographersPage({ searchParams }: PageProps<"/phone-photographers">) {
  const { h1, text, banner } = await getPageEdits("/phone-photographers");
  const title = h1 || "Browse photographers";
  return (
    <>
    {banner && <PageHero imageUrl={banner} alt={title} title={title} text={text} />}
    <section className={`container-page ${banner ? "pb-8 pt-2" : "py-8"}`}>
      {!banner && <h1 className="heading-page">{title}</h1>}
      {!banner && text && <p data-under-h1 className="mt-2 text-muted">{text}</p>}
      <div className="mt-8">
        <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton />}><PhotographerResults filters={{}} searchParams={NO_PARAMS} basePath="/phone-photographers" /></DefaultResults>}>
          <PhotographerResults filters={{}} searchParams={searchParams} basePath="/phone-photographers" />
        </Suspense>
      </div>
    </section>
    </>
  );
}
