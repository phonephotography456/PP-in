import { ProfileView, profileMetadata } from "@/components/ProfileView";
import { staticParams } from "@/lib/sitemap-data";

// Internal route: the public URL is /phone-photographers/p/<slug>?service=<service>. proxy.ts rewrites it here so the service
// is a route param (prerendered and cached) instead of request data (rendered on every visit). Direct hits redirect back.
export const generateMetadata = async ({ params }: { params: Promise<{ slug: string; service: string }> }) => profileMetadata((await params).slug);

export const instant = false;
export const generateStaticParams = () =>
  staticParams((d) => d.profiles.flatMap((x) => x.services.map((service) => ({ slug: x.slug, service }))), { slug: "_", service: "_" });

export default async function ProfileServicePage({ params }: { params: Promise<{ slug: string; service: string }> }) {
  const { slug, service } = await params;
  return <ProfileView slug={slug} service={service} />;
}
