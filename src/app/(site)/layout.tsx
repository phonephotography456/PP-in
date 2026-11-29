import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getBranding, getLinkableServices } from "@/lib/public";

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  // cached; only services with published packages are linked
  const [services, { logoUrl }] = await Promise.all([getLinkableServices(), getBranding()]);
  return (
    <>
      <SiteHeader services={services} logoUrl={logoUrl} />
      <div className="flex-1 pt-16">{children}</div>
      <SiteFooter services={services} logoUrl={logoUrl} />
    </>
  );
}
