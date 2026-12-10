import { notFound } from "next/navigation";
import { AdminForm, AdminImageField } from "@/components/AdminForm";
import { EditorNav, SeoAndStatusFields } from "@/components/CmsAdmin";
import { Field, PageTitle } from "@/components/PanelUI";
import { LazyRichTextEditor } from "@/components/LazyRichTextEditor";
import { StatusBadge } from "@/components/StatusBadge";
import { getBlogForEdit, getTeamOptions, isUuid } from "@/lib/admin-data";
import { EMPTY_DOC } from "@/lib/rich-text";
import { saveBlogPost } from "../../actions";

export const metadata = { title: "Edit Blog Post" };

export default async function EditBlogPost({ params }: PageProps<"/admin/blog/[id]">) {
  const { id } = await params;
  const [post, team] = await Promise.all([id === "new" ? null : isUuid(id) ? getBlogForEdit(id) : null, getTeamOptions()]);
  if (id !== "new" && !post) notFound();
  const imageBase = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "") ?? "";
  return (
    <>
      <EditorNav back="/admin/blog" backLabel="All posts" preview={post ? `/admin/blog/${post.id}/preview` : undefined} live={post?.status === "published" ? `/blog/${post.slug}` : undefined} />
      <PageTitle title={post ? "Edit post" : "New post"} action={post && <StatusBadge status={post.status} />} />
      <AdminForm action={saveBlogPost} submit="Save" keepValues className="card grid gap-4 p-5 sm:p-6 md:grid-cols-2">
        {post && <input type="hidden" name="id" value={post.id} />}
        <Field label="Title" className="md:col-span-2"><input name="title" required maxLength={200} defaultValue={post?.title ?? ""} className="input" /></Field>
        <Field label="URL slug" className="md:col-span-2">
          <div className="flex items-center gap-1"><span className="text-sm text-muted">/blog/</span><input name="slug" maxLength={120} defaultValue={post?.slug ?? ""} className="input" placeholder="made-from-the-title" /></div>
        </Field>
        <Field label="Written by">
          <select name="authorId" defaultValue={post?.authorId ?? ""} className="input">
            <option value="">No author shown</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.role})</option>)}
          </select>
        </Field>
        <Field label="Reviewed and approved by">
          <select name="reviewerId" defaultValue={post?.reviewerId ?? ""} className="input">
            <option value="">No reviewer shown</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.role})</option>)}
          </select>
        </Field>
        <Field label="Featured image (optional)" className="md:col-span-2"><AdminImageField name="featuredImageUrl" defaultUrl={post?.featuredImageUrl ?? undefined} optional /></Field>
        <Field label="Excerpt" className="md:col-span-2"><textarea name="excerpt" maxLength={500} defaultValue={post?.excerpt ?? ""} className="input min-h-16" placeholder="Short summary for the blog list" /></Field>
        <div className="md:col-span-2">
          <p className="label">Content</p>
          <LazyRichTextEditor name="content" defaultValue={post?.content ?? EMPTY_DOC} imageBase={imageBase} />
        </div>
        <div className="md:col-span-2"><SeoAndStatusFields v={post ?? undefined} indexHint="Untick for thin or temporary posts. Drafts are never public." /></div>
      </AdminForm>
    </>
  );
}
