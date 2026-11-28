import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getLinkableServices } from "@/lib/public";

export default async function SiteLayout({ children }: LayoutProps<"/">) {
  const services = await getLinkableServices(); // cached; only services with published packages are linked
  return (
    <>
      <SiteHeader services={services} />
      <div className="flex-1">{children}</div>
      <SiteFooter services={services} />
    </>
  );
}
