import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { PageHero } from "@/components/PageHero";
import { pageJsonLd } from "@/lib/jsonld";
import { Suspense } from "react";
import { DefaultResults } from "@/components/DefaultResults";
import { CardGridSkeleton } from "@/components/Skeletons";
import { NO_PARAMS, PhotographerResults } from "@/components/Listing";
import { getPageEdits } from "@/lib/public";
import { CLEAN } from "@/lib/query-variant";
import { photographersMetadata } from "@/lib/route-metadata";

// Metadata takes no searchParams, so it is prerendered into <head>. ?page=N is served by /q-variant/<v> (proxy.ts).
export const generateMetadata = (): Promise<Metadata> => photographersMetadata(CLEAN);

export default async function PhotographersPage({ searchParams }: PageProps<"/phone-photographers">) {
  const { h1, text, banner } = await getPageEdits("/phone-photographers");
  const title = h1 || "Browse photographers";
  return (
    <>
    <JsonLd data={pageJsonLd({ type: "CollectionPage", name: title, description: text, path: "/phone-photographers" })} />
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
