import Link from "next/link";
import { AdminForm } from "@/components/AdminForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { getBlogList, getLandingList, getPageDetails, pageOf } from "@/lib/admin-data";
import { EDITABLE_PAGES, type PageEdits } from "@/lib/page-seo";
import { savePageDetails } from "../actions";

export const metadata = { title: "Page Details" };

function PageRow({ path, label, edits }: { path: string; label: string; edits?: PageEdits }) {
  const edited = !!edits && Object.values(edits).some(Boolean);
  return (
    <li className="card p-4">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{label}</span>
          <span className="break-all text-sm text-muted">{path}</span>
          <span className="ml-auto text-sm font-semibold underline">{edited ? "Edit (changed)" : "Edit"}</span>
        </summary>
        <AdminForm action={savePageDetails} submit="Save" className="mt-4 grid gap-4" keepValues>
          <input type="hidden" name="path" value={path} />
          <Field label="H1 heading"><input name="h1" maxLength={200} defaultValue={edits?.h1 ?? ""} className="input" placeholder="Leave empty for the default" /></Field>
          <Field label="Title"><input name="title" maxLength={200} defaultValue={edits?.title ?? ""} className="input" placeholder="Leave empty for the default. Used exactly as typed; about 60 characters." /></Field>
          <Field label="Meta description"><textarea name="description" maxLength={300} defaultValue={edits?.description ?? ""} className="input min-h-16" placeholder="Leave empty for the default. About 150 characters." /></Field>
          <Link href={path} target="_blank" className="text-sm font-semibold underline">View page</Link>
        </AdminForm>
      </details>
    </li>
  );
}

/** Pages whose H1, title and meta description are already edited elsewhere: link there. */
function LinkList({ title, items }: { title: string; items: { key: string; label: string; path: string; href: string }[] }) {
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      {items.length === 0 ? <p className="card p-4 text-sm text-muted">None yet.</p> : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.key} className="card flex flex-wrap items-center gap-x-3 gap-y-1 p-4">
              <span className="font-semibold">{i.label}</span>
              <span className="break-all text-sm text-muted">{i.path}</span>
              <Link href={i.href} className="ml-auto text-sm font-semibold underline">Edit</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function PageDetailsAdmin({ searchParams }: PageProps<"/admin/page-details">) {
  const sp = await searchParams;
  const bp = pageOf(sp.bpage);
  const lp = pageOf(sp.lpage);
  const [{ edits, serviceList }, { rows: posts, hasNext: morePosts }, { rows: landing, hasNext: moreLanding }] = await Promise.all([getPageDetails(), getBlogList(bp), getLandingList(lp)]);
  return (
    <>
      <PageTitle title="Page Details" sub="H1 heading, title and meta description of the public pages." />
      <ul className="space-y-2">
        {EDITABLE_PAGES.map((p) => <PageRow key={p.path} path={p.path} label={p.label} edits={edits.get(p.path)} />)}
      </ul>
      <section className="mt-8">
        <h2 className="mb-3 text-lg font-bold">Service pages</h2>
        <ul className="space-y-2">
          {serviceList.map((s) => <PageRow key={s.slug} path={`/services/${s.slug}`} label={s.name} edits={edits.get(`/services/${s.slug}`)} />)}
        </ul>
      </section>
      <LinkList title="Blog posts" items={posts.map((p) => ({ key: p.id, label: p.title, path: `/blog/${p.slug}`, href: `/admin/blog/${p.id}` }))} />
      <Pager path="/admin/page-details" sp={sp} page={bp} hasNext={morePosts} param="bpage" />
      <LinkList title="Landing pages" items={landing.map((p) => ({ key: p.id, label: p.name, path: `/${p.slug}`, href: `/admin/landing-pages/${p.id}` }))} />
      <Pager path="/admin/page-details" sp={sp} page={lp} hasNext={moreLanding} param="lpage" />
      <LinkList title="State and city pages" items={[{ key: "locations", label: "State and city headings (title and description are automatic)", path: "/phone-photographers/…", href: "/admin/locations" }]} />
    </>
  );
}
