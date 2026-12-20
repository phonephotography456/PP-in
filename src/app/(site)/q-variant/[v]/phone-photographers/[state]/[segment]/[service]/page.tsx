// Internal route (proxy.ts rewrites to it): same page as the public URL, but its metadata comes from the <page>.<mask> segment,
// so canonical, robots and title are prerendered into <head> (a streamed canonical in <body> is ignored by Google).
// Direct hits are redirected back by proxy.ts. Params are known to Next.js through generateStaticParams; any other value renders
// on its first request and is cached like the rest (lifetime: lib/variant-life.ts).
import CityServicePage from "@/app/(site)/phone-photographers/[state]/[segment]/[service]/page";
import { listingMetadata } from "@/components/PhotographerListingPage";
import { variantOrNotFound } from "@/lib/variant-route";

export const instant = false;
export const generateStaticParams = () => [{ v: "_", state: "_", segment: "_", service: "_" }];

export async function generateMetadata({ params }: PageProps<"/q-variant/[v]/phone-photographers/[state]/[segment]/[service]">) {
  return listingMetadata(params, await variantOrNotFound((await params).v));
}

export default async function Page(props: PageProps<"/q-variant/[v]/phone-photographers/[state]/[segment]/[service]">) {
  await variantOrNotFound((await props.params).v);
  return <CityServicePage {...props} />;
}
