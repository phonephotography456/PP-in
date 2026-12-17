import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/AdminForm";
import { LazyRichTextEditor } from "@/components/LazyRichTextEditor";
import { PageTitle } from "@/components/PanelUI";
import { getPageContent } from "@/lib/admin-data";
import { hasContent } from "@/lib/page-seo";
import { EMPTY_DOC } from "@/lib/rich-text";
import { savePageContent } from "../../actions";

export const metadata = { title: "Page content" };

export default async function PageContentAdmin({ searchParams }: PageProps<"/admin/page-details/content">) {
  const { path } = await searchParams;
  if (typeof path !== "string" || !hasContent(path)) notFound();
  const content = await getPageContent(path);
  const imageBase = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "") ?? "";
  return (
    <>
      <div className="mb-4 flex justify-between gap-3 text-sm font-semibold underline">
        <Link href="/admin/page-details">← Page Details</Link>
        <Link href={path} target="_blank">View page</Link>
      </div>
      <PageTitle title="Written content" sub={`Shown below the cards on ${path}`} />
      <AdminForm key={path} action={savePageContent} submit="Save" keepValues className="card grid gap-4 p-5 sm:p-6">
        <input type="hidden" name="path" value={path} />
        <LazyRichTextEditor name="content" defaultValue={content ?? EMPTY_DOC} imageBase={imageBase} />
        <p className="text-sm text-muted">Clear the editor and save to remove the text from the page.</p>
      </AdminForm>
    </>
  );
}
