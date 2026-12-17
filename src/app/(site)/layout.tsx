import { SiteFooter } from "@/components/SiteFooter";
import { Suspense } from "react";
import { NavigationProgress } from "@/components/NavigationProgress";
import { SiteHeader } from "@/components/SiteHeader";
import { getBranding, getLinkableServices } from "@/lib/public";

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  // cached; only services with published packages are linked
  const [services, { logoUrl, copyright, social }] = await Promise.all([getLinkableServices(), getBranding()]);
  return (
    <>
      <Suspense fallback={null}><NavigationProgress /></Suspense>
      <SiteHeader services={services} logoUrl={logoUrl} />
      <main className="flex-1 pt-16">{children}</main>
      <SiteFooter services={services} logoUrl={logoUrl} copyright={copyright} social={social} />
    </>
  );
}
