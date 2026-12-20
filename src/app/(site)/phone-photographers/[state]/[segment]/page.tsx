import { PhotographerListingPage, listingMetadata } from "@/components/PhotographerListingPage";
import { CLEAN } from "@/lib/query-variant";
import { staticParams } from "@/lib/sitemap-data";

const split = (path: string) => { const [state, segment] = path.split("/"); return { state, segment }; };
// Slugs not prerendered at build (added later) render on their first request (then cached like the rest); the
// heading is not wrapped in <Suspense> so prerendered pages paint it with the shell. `instant = false` allows that.
export const instant = false;
export const generateStaticParams = () =>
  staticParams((d) => [...d.cities, ...d.stateServices].map((x) => split(x.path)), { state: "_", segment: "_" });

// [segment] is a city slug (/karnataka/bengaluru) or a service slug (/karnataka/wedding).
export const generateMetadata = ({ params }: PageProps<"/phone-photographers/[state]/[segment]">) => listingMetadata(params, CLEAN);

export default function StateSegmentPage({ params, searchParams }: PageProps<"/phone-photographers/[state]/[segment]">) {
  return <PhotographerListingPage params={params} searchParams={searchParams} />;
}
