import { notFound } from "next/navigation";
import { BlogPostView } from "@/components/CmsViews";
import { getBlogForEdit, isUuid } from "@/lib/admin-data";

export const metadata = { title: "Preview", robots: { index: false, follow: false } };

/** Admin-only (proxy + RoleGuard + asAdmin/RLS): drafts render exactly as the public page would. */
export default async function PreviewBlogPost({ params }: PageProps<"/admin/blog/[id]/preview">) {
  const { id } = await params;
  const post = isUuid(id) ? await getBlogForEdit(id) : null;
  if (!post) notFound();
  return (
    <>
      <p className="mb-4 rounded-md border border-line bg-canvas px-4 py-2 text-sm"><strong>Preview</strong> · {post.status === "published" ? "Published" : "Draft: not visible to visitors"}</p>
      <div className="bg-canvas"><BlogPostView post={post} /></div>
    </>
  );
}
