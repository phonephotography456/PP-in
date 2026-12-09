import { notFound } from "next/navigation";
import { AdminForm, AdminImageField } from "@/components/AdminForm";
import { EditorNav, SeoAndStatusFields } from "@/components/CmsAdmin";
import { LandingFilterFields } from "@/components/LandingFilterFields";
import { Field, PageTitle } from "@/components/PanelUI";
import { LazyRichTextEditor } from "@/components/LazyRichTextEditor";
import { StatusBadge } from "@/components/StatusBadge";
import { getLandingForEdit, getLandingOptions, isUuid } from "@/lib/admin-data";
import { countLandingResults } from "@/lib/public";
import { EMPTY_DOC } from "@/lib/rich-text";
import { saveLandingPage } from "../../actions";

export const metadata = { title: "Edit Landing Page" };

export default async function EditLandingPage({ params }: PageProps<"/admin/landing-pages/[id]">) {
  const { id } = await params;
  const [lp, options] = await Promise.all([id === "new" ? null : isUuid(id) ? getLandingForEdit(id) : null, getLandingOptions()]);
  if (id !== "new" && !lp) notFound();
  const results = lp ? await countLandingResults(lp.filters) : null;
  const imageBase = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "") ?? "";
  return (
    <>
      <EditorNav back="/admin/landing-pages" backLabel="All landing pages" preview={lp ? `/admin/landing-pages/${lp.id}/preview` : undefined} live={lp?.status === "published" ? `/${lp.slug}` : undefined} />
      <PageTitle title={lp ? "Edit landing page" : "New landing page"} action={lp && <StatusBadge status={lp.status} />}
        sub={results === null ? undefined : results ? `${results} eligible ${results === 1 ? "package matches" : "packages match"} these filters right now.` : "No eligible packages match these filters right now: the page shows no listings and is not indexed."} />
      <AdminForm action={saveLandingPage} submit="Save" keepValues className="card grid gap-6 p-5 sm:p-6">
        {lp && <input type="hidden" name="id" value={lp.id} />}
        <section className="grid gap-4 md:grid-cols-2">
          <h2 className="font-bold md:col-span-2">Basic details</h2>
          <Field label="Page name (admin only)"><input name="name" required maxLength={200} defaultValue={lp?.name ?? ""} className="input" /></Field>
          <Field label="URL slug">
            <div className="flex items-center gap-1"><span className="text-sm text-muted">/</span><input name="slug" maxLength={120} defaultValue={lp?.slug ?? ""} className="input" placeholder="wedding-photographers-in-mumbai" /></div>
          </Field>
          <Field label="Banner image (optional)" className="md:col-span-2"><AdminImageField name="bannerImageUrl" defaultUrl={lp?.bannerImageUrl ?? undefined} optional /></Field>
          <Field label="Banner heading (page H1)"><input name="bannerHeading" maxLength={200} defaultValue={lp?.bannerHeading ?? ""} className="input" placeholder="Defaults to the page name" /></Field>
          <Field label="Banner subtitle"><input name="bannerSubtitle" maxLength={500} defaultValue={lp?.bannerSubtitle ?? ""} className="input" /></Field>
        </section>
        <section className="grid gap-4 border-t border-line pt-4">
          <h2 className="font-bold">Listing filters</h2>
          <LandingFilterFields options={options} value={lp ?? undefined} />
        </section>
        <section className="grid gap-2 border-t border-line pt-4">
          <h2 className="font-bold">Written content</h2>
          <p className="text-xs text-muted">Shown below the listings.</p>
          <LazyRichTextEditor name="content" defaultValue={lp?.content ?? EMPTY_DOC} imageBase={imageBase} />
        </section>
        <SeoAndStatusFields v={lp ?? undefined} indexHint="Even when ticked, the page is only indexed while it has at least one eligible package. Drafts are never public." />
      </AdminForm>
    </>
  );
}
