import { PageTitle } from "@/components/PanelUI";
import { ServicesManager } from "@/components/ServicesManager";
import { getServicesData } from "@/lib/photographer";

export const metadata = { title: "Services & Packages" };

export default async function ServicesPage() {
  const data = await getServicesData();
  return (
    <>
      <PageTitle title="Services & Packages" sub="One Basic, Standard and Premium package per service. You do not need all three." />
      <ServicesManager data={data} />
    </>
  );
}
