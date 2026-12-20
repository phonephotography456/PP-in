import { PhotographerListingPage, listingMetadata } from "@/components/PhotographerListingPage";
import { CLEAN } from "@/lib/query-variant";
import { staticParams } from "@/lib/sitemap-data";

// Slugs not prerendered at build (added later) render on their first request (then cached like the rest); the
// heading is not wrapped in <Suspense> so prerendered pages paint it with the shell. `instant = false` allows that.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.states.map((s) => ({ state: s.path })), { state: "_" });

export const generateMetadata = ({ params }: PageProps<"/phone-photographers/[state]">) => listingMetadata(params, CLEAN);

export default function StatePage({ params, searchParams }: PageProps<"/phone-photographers/[state]">) {
  return <PhotographerListingPage params={params} searchParams={searchParams} />;
}
