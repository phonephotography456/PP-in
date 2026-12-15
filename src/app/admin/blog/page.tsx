import Link from "next/link";
import { Act } from "@/components/AdminForm";
import { formatDate } from "@/components/CmsViews";
import { DataTable, PageTitle } from "@/components/PanelUI";
import { StatusBadge } from "@/components/StatusBadge";
import { Pager } from "@/components/Pager";
import { getBlogList, pageOf } from "@/lib/admin-data";
import { deleteBlogPost, setBlogStatus } from "../actions";

export const metadata = { title: "Admin Blog Posts" };

export default async function AdminBlog({ searchParams }: PageProps<"/admin/blog">) {
  const sp = await searchParams;
  const page = pageOf(sp.page);
  const { rows, hasNext } = await getBlogList(page);
  return (
    <>
      <PageTitle title="Blog posts" sub="Content management. Only published posts appear on /blog." action={<Link href="/admin/blog/new" className="btn-primary">New post</Link>} />
      {rows.length === 0 ? <p className="card p-6 text-sm text-muted">{page > 1 ? "No more posts." : "No posts yet."}</p> : (
        <DataTable head={["Title", "Status", "Updated", "Actions"]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link href={`/admin/blog/${r.id}`} className="font-semibold hover:underline">{r.title}</Link>
                <p className="text-xs text-muted">/blog/{r.slug}{r.isIndexable ? "" : " · noindex"}</p>
              </td>
              <td><StatusBadge status={r.status} /></td>
              <td className="whitespace-nowrap text-muted">{formatDate(r.updatedAt)}</td>
              <td>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/admin/blog/${r.id}`} className="btn-outline btn-sm">Edit</Link>
                  <Link href={r.status === "published" ? `/blog/${r.slug}` : `/admin/blog/${r.id}/preview`} target="_blank" prefetch={false} className="btn-outline btn-sm">Preview</Link>
                  <Act action={setBlogStatus} fields={{ id: r.id, status: r.status === "published" ? "draft" : "published" }} label={r.status === "published" ? "Unpublish" : "Publish"} />
                  <Act action={deleteBlogPost} fields={{ id: r.id }} label="Delete" variant="danger" confirm={`Delete "${r.title}"? This cannot be undone.`} />
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pager path="/admin/blog" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
