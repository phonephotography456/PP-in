import Link from "next/link";
import { AdminForm } from "@/components/AdminForm";
import { DataTable, Field, PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { StatusBadge } from "@/components/StatusBadge";
import { CategoryBadge } from "@/components/VerifiedRating";
import { getCategorisation, pageOf } from "@/lib/admin-data";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/format";
import { saveCategoryLimits, setPhotographerCategory } from "../actions";

export const metadata = { title: "Categorisation" };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default async function CategorisationPage({ searchParams }: PageProps<"/admin/categorisation">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const page = pageOf(sp.page);
  const { limitOf, rows, hasNext } = await getCategorisation({ q, page });
  return (
    <>
      <PageTitle title="Categorisation" sub="New photographers move to Level 1 automatically 30 days after approval. Every other change is made here." />

      <AdminForm action={saveCategoryLimits} submit="Save limits" keepValues className="card grid gap-4 p-6 sm:grid-cols-5">
        <h2 className="font-bold sm:col-span-5">Services allowed per category</h2>
        {CATEGORIES.map((c) => (
          <Field key={c} label={CATEGORY_LABEL[c]}>
            <input name={c} type="number" min={1} max={100} defaultValue={limitOf[c] ?? ""} placeholder="No limit" className="input" />
          </Field>
        ))}
      </AdminForm>

      <h2 className="mb-3 mt-8 font-bold">Photographers</h2>
      <form className="mb-4 flex flex-wrap gap-3">
        <input name="q" defaultValue={q} className="input sm:max-w-xs" placeholder="Search photographer name…" aria-label="Search photographer name" />
        <button className="btn-outline">Search</button>
      </form>
      <DataTable head={["Photographer", "Status", "Category", "Services", "Change category"]}>
        {rows.length === 0 && <tr><td colSpan={5} className="text-muted">{q || page > 1 ? "No photographers match." : "No photographers yet."}</td></tr>}
        {rows.map((p) => {
          const limit = limitOf[p.category];
          return (
            <tr key={p.id}>
              <td className="font-semibold"><Link href={`/admin/photographers?view=${p.id}`} className="hover:text-brand">{p.name}</Link></td>
              <td><StatusBadge status={p.status} /></td>
              <td>
                <CategoryBadge category={p.category} />
                {p.category === "new" && p.newUntil && <div className="mt-1 text-xs text-muted">Level 1 on {day(p.newUntil)}</div>}
              </td>
              <td className={limit !== null && p.services > limit ? "font-semibold text-danger-strong" : ""}>
                {p.services}{limit !== null && ` / ${limit}`}
              </td>
              <td>
                <AdminForm action={setPhotographerCategory} submit="Save" submitClass="btn-outline btn-sm" keepValues className="flex flex-wrap items-start gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <select name="category" defaultValue={p.category} aria-label={`Category of ${p.name}`} className="input w-auto py-1.5">
                    {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                  </select>
                </AdminForm>
              </td>
            </tr>
          );
        })}
      </DataTable>
      <Pager path="/admin/categorisation" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
