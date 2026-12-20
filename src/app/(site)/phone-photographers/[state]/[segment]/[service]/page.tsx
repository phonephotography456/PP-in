import { PhotographerListingPage, listingMetadata } from "@/components/PhotographerListingPage";
import { CLEAN } from "@/lib/query-variant";
import { staticParams } from "@/lib/sitemap-data";

// Slugs not prerendered at build (added later) render on their first request (then cached like the rest); the
// heading is not wrapped in <Suspense> so prerendered pages paint it with the shell. `instant = false` allows that.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.cityServices.map((x) => {
  const [state, segment, service] = x.path.split("/");
  return { state, segment, service };
}), { state: "_", segment: "_", service: "_" });

export const generateMetadata = ({ params }: PageProps<"/phone-photographers/[state]/[segment]/[service]">) => listingMetadata(params, CLEAN);

export default function CityServicePage({ params, searchParams }: PageProps<"/phone-photographers/[state]/[segment]/[service]">) {
  return <PhotographerListingPage params={params} searchParams={searchParams} />;
}
