import type { Metadata } from "next";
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
  const { h1, text } = await getPageEdits("/phone-photographers");
  return (
    <section className="container-page py-8">
      <h1 className="heading-page">{h1 || "Browse photographers"}</h1>
      {text && <p data-under-h1 className="mt-2 max-w-3xl text-muted">{text}</p>}
      <div className="mt-8">
        <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton />}><PhotographerResults filters={{}} searchParams={NO_PARAMS} basePath="/phone-photographers" /></DefaultResults>}>
          <PhotographerResults filters={{}} searchParams={searchParams} basePath="/phone-photographers" />
        </Suspense>
      </div>
    </section>
  );
}
