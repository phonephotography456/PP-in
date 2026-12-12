import { getPageEdits } from "@/lib/public";
import { Suspense } from "react";
import { FiltersBar, FiltersFallback } from "@/components/FiltersBar";
import { PackageResults } from "@/components/Listing";
import { CardGridSkeleton } from "@/components/Skeletons";
import { pageMetadata } from "@/lib/seo";

// Internal search results: every filter combination is a duplicate view of other pages, so never indexed.
export const generateMetadata = async () => pageMetadata({
  edits: await getPageEdits("/search"),
  path: "/search",
  title: "Search smartphone photographer packages",
  description: "Search smartphone photographer packages by service, location, phone and price.",
  index: false,
});

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { h1 } = await getPageEdits("/search");
  return (
    <>
      <section className="container-page pt-8">
        <h1 className="heading-page">{h1 || "Search results"}</h1>
        <p className="mt-1 text-muted">Click any package to see the photographer&apos;s full service page.</p>
        <div className="mt-6">
          <Suspense fallback={<FiltersFallback action="/search" />}>
            <FiltersBar action="/search" searchParams={searchParams} />
          </Suspense>
        </div>
      </section>
      <Suspense fallback={<div className="container-page pt-10"><CardGridSkeleton /></div>}>
        <PackageResults searchParams={searchParams} />
      </Suspense>
    </>
  );
}
