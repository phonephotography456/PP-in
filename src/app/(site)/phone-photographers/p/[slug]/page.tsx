import { ProfileView, profileMetadata } from "@/components/ProfileView";
import { staticParams } from "@/lib/sitemap-data";

export const generateMetadata = async ({ params }: PageProps<"/phone-photographers/p/[slug]">) => profileMetadata((await params).slug);

// Prerender every listed profile (first service); other approved profiles render on first request, then are cached.
// `instant = false` allows that. Other services: see [service]/page.tsx.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.profiles.map((x) => ({ slug: x.slug })), { slug: "_" });

export default async function ProfilePage({ params }: PageProps<"/phone-photographers/p/[slug]">) {
  return <ProfileView slug={(await params).slug} />;
}
