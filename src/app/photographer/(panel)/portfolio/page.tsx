import Link from "next/link";
import { PageTitle } from "@/components/PanelUI";
import { PortfolioManager } from "@/components/PortfolioManager";
import { MAX_PORTFOLIO_IMAGES, getPortfolioData } from "@/lib/photographer";

export const metadata = { title: "My Portfolio" };

export default async function PortfolioPage() {
  const data = await getPortfolioData();
  return (
    <>
      <PageTitle title="My Portfolio" sub={`One portfolio for each service you offer. ${data.used} of ${MAX_PORTFOLIO_IMAGES} images used.`} />
      <PortfolioManager
        data={data}
        empty={<>Add a package in <Link href="/photographer/services" className="font-semibold text-ink underline underline-offset-4">Services &amp; Packages</Link> first. Each service with a package gets its own portfolio here.</>}
      />
    </>
  );
}
