import Link from "next/link";
import { Act } from "@/components/AdminForm";
import { formatDate } from "@/components/CmsViews";
import { DataTable, PageTitle } from "@/components/PanelUI";
import { StatusBadge } from "@/components/StatusBadge";
import { Pager } from "@/components/Pager";
import { getLandingList, pageOf } from "@/lib/admin-data";
import { deleteLandingPage, setLandingStatus } from "../actions";

export const metadata = { title: "Admin Landing Pages" };

export default async function AdminLandingPages({ searchParams }: PageProps<"/admin/landing-pages">) {
  const sp = await searchParams;
  const page = pageOf(sp.page);
  const { rows, hasNext } = await getLandingList(page);
  return (
    <>
      <PageTitle title="Landing pages" sub="Content management. SEO pages whose photographer listings come from their filters." action={<Link href="/admin/landing-pages/new" className="btn-primary">New landing page</Link>} />
      {rows.length === 0 ? <p className="card p-6 text-sm text-muted">{page > 1 ? "No more pages." : "No landing pages yet."}</p> : (
        <DataTable head={["Page", "Status", "Updated", "Actions"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link href={`/admin/landing-pages/${r.id}`} className="font-semibold hover:underline">{r.name}</Link>
                <p className="text-xs text-muted">/{r.slug}{r.isIndexable ? "" : " · noindex"}</p>
              </td>
              <td><StatusBadge status={r.status} /></td>
              <td className="whitespace-nowrap text-muted">{formatDate(r.updatedAt)}</td>
              <td>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/admin/landing-pages/${r.id}`} className="btn-outline btn-sm">Edit</Link>
                  <Link href={r.status === "published" ? `/${r.slug}` : `/admin/landing-pages/${r.id}/preview`} target="_blank" prefetch={false} className="btn-outline btn-sm">Preview</Link>
                  <Act action={setLandingStatus} fields={{ id: r.id, status: r.status === "published" ? "draft" : "published" }} label={r.status === "published" ? "Unpublish" : "Publish"} />
                  <Act action={deleteLandingPage} fields={{ id: r.id }} label="Delete" variant="danger" confirm={`Delete "${r.name}"? This cannot be undone.`} />
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pager path="/admin/landing-pages" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
