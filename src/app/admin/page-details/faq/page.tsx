import Link from "next/link";
import { notFound } from "next/navigation";
import { FaqEditor } from "@/components/FaqEditor";
import { PageTitle } from "@/components/PanelUI";
import { getPageFaqs } from "@/lib/admin-data";
import { hasContent } from "@/lib/page-seo";

export const metadata = { title: "Page FAQs" };

export default async function PageFaqsAdmin({ searchParams }: PageProps<"/admin/page-details/faq">) {
  const { path } = await searchParams;
  if (typeof path !== "string" || !hasContent(path)) notFound();
  const faqs = await getPageFaqs(path);
  return (
    <>
      <div className="mb-4 flex justify-between gap-3 text-sm font-semibold underline">
        <Link href="/admin/page-details">← Page Details</Link>
        <Link href={path} target="_blank">View page</Link>
      </div>
      <PageTitle title="FAQs" sub={`Shown below the written content on ${path}`} />
      <FaqEditor key={path} path={path} initial={faqs} />
    </>
  );
}
