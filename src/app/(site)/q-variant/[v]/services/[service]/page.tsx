// Internal route (proxy.ts rewrites to it): same page as the public URL, but its metadata comes from the <page>.<mask> segment,
// so canonical, robots and title are prerendered into <head> (a streamed canonical in <body> is ignored by Google).
// Direct hits are redirected back by proxy.ts. Params are known to Next.js through generateStaticParams; any other value renders
// on its first request and is cached like the rest (lifetime: lib/variant-life.ts).
import ServicePage from "@/app/(site)/services/[service]/page";
import { serviceMetadata } from "@/lib/route-metadata";
import { variantOrNotFound } from "@/lib/variant-route";

export const instant = false;
export const generateStaticParams = () => [{ v: "_", service: "_" }];

export async function generateMetadata({ params }: PageProps<"/q-variant/[v]/services/[service]">) {
  const { v, service } = await params;
  return serviceMetadata(service, await variantOrNotFound(v));
}

export default async function Page(props: PageProps<"/q-variant/[v]/services/[service]">) {
  await variantOrNotFound((await props.params).v);
  return <ServicePage {...props} />;
}
