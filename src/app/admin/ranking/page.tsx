import { Act, AdminForm } from "@/components/AdminForm";
import { DataTable, Field, PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { PhotographerPicker } from "@/components/PhotographerPicker";
import { getRanking, pageOf } from "@/lib/admin-data";
import { CATEGORY_LABEL, LEVEL_LABEL, inr, type Category, type Level } from "@/lib/format";
import { MAX_PER_PHOTOGRAPHER, SPONSORED_SLOTS } from "@/lib/ranking";
import { addSponsoredPlacement, removeSponsoredPlacement, saveRankingRules } from "../actions";

export const metadata = { title: "Ranking" };

const RULE_LABEL: Record<string, string> = {
  category: "Photographer category (Pro first)",
  rating: "Rating (weighted by number of reviews)",
  price: "Price (cheaper first)",
  newest: "Newest package first",
};
const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function RankingPage({ searchParams }: PageProps<"/admin/ranking">) {
  const sp = await searchParams;
  const page = pageOf(sp.page);
  const { rules, placements, hasNext, services, top } = await getRanking(page);
  return (
    <>
      <PageTitle title="Ranking" sub={`Order of packages in the "Recommended" view. A photographer's next package after ${MAX_PER_PHOTOGRAPHER} waits for the others.`} />

      <AdminForm action={saveRankingRules} submit="Save ranking" keepValues className="card grid gap-3 p-6">
        <h2 className="font-bold">Rules: number 1 decides first, the next number breaks ties</h2>
        {rules.map((r) => (
          <div key={r.key} className="flex flex-wrap items-center gap-3">
            <input name={`priority:${r.key}`} type="number" min={1} max={100} required defaultValue={r.priority} aria-label={`Order of ${r.key}`} className="input w-20" />
            <label className="flex items-center gap-2"><input type="checkbox" name={`enabled:${r.key}`} defaultChecked={r.enabled} /> {RULE_LABEL[r.key] ?? r.key}</label>
          </div>
        ))}
      </AdminForm>

      <h2 className="mb-3 mt-8 font-bold">Sponsored placements (up to {SPONSORED_SLOTS} at the top, labelled &quot;Sponsored&quot;)</h2>
      <AdminForm action={addSponsoredPlacement} submit="Add placement" className="card grid gap-4 p-6 sm:grid-cols-5">
        <div>
          <p className="label">Photographer</p>
          <PhotographerPicker name="photographerId" approvedOnly required any="Choose" />
        </div>
        <Field label="Service">
          <select name="serviceId" defaultValue="" className="input"><option value="">All services</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </Field>
        <Field label="From"><input name="from" type="date" required className="input" /></Field>
        <Field label="To"><input name="to" type="date" required className="input" /></Field>
        <Field label="Priority"><input name="priority" type="number" defaultValue={0} className="input" /></Field>
      </AdminForm>
      <div className="mt-4">
        <DataTable head={["Photographer", "Service", "From", "To", "Priority", ""]}>
          {placements.length === 0 && <tr><td colSpan={6} className="text-muted">No sponsored placements.</td></tr>}
          {placements.map((p) => (
            <tr key={p.id}>
              <td className="font-semibold">{p.photographer}</td>
              <td>{p.service ?? "All services"}</td>
              <td>{day(p.starts_at)}</td>
              <td>{day(p.ends_at)}</td>
              <td>{p.priority}</td>
              <td><Act action={removeSponsoredPlacement} fields={{ id: p.id }} label="Remove" variant="danger" confirm="Remove this placement?" /></td>
            </tr>
          ))}
        </DataTable>
        <Pager path="/admin/ranking" sp={sp} page={page} hasNext={hasNext} />
      </div>

      <h2 className="mb-3 mt-8 font-bold">Current top 20 packages</h2>
      <DataTable head={["Position", "Photographer", "Package", "Category", "Rating score", "Price"]}>
        {top.length === 0 && <tr><td colSpan={6} className="text-muted">No published packages yet.</td></tr>}
        {top.map((t) => (
          <tr key={t.position}>
            <td>{t.position}</td>
            <td className="font-semibold">{t.photographer}</td>
            <td>{t.service} · {LEVEL_LABEL[t.level as Level]}</td>
            <td>{CATEGORY_LABEL[t.category as Category]}</td>
            <td>{t.rating}</td>
            <td>{inr(Number(t.price))}</td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}
