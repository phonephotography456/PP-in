// Internal route (proxy.ts rewrites to it): same page as the public URL, but its metadata comes from the <page>.<mask> segment,
// so canonical, robots and title are prerendered into <head> (a streamed canonical in <body> is ignored by Google).
// Direct hits are redirected back by proxy.ts. Params are known to Next.js through generateStaticParams; any other value renders
// on its first request and is cached like the rest (lifetime: lib/variant-life.ts).
import PhotographersPage from "@/app/(site)/phone-photographers/page";
import { photographersMetadata } from "@/lib/route-metadata";
import { variantOrNotFound } from "@/lib/variant-route";

export const instant = false;
export const generateStaticParams = () => [{ v: "_" }];

export async function generateMetadata({ params }: PageProps<"/q-variant/[v]/phone-photographers">) {
  return photographersMetadata(await variantOrNotFound((await params).v));
}

export default async function Page(props: PageProps<"/q-variant/[v]/phone-photographers">) {
  await variantOrNotFound((await props.params).v);
  return <PhotographersPage {...props} />;
}
