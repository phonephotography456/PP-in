import Link from "next/link";
import { DataTable, PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { CategoryBadge } from "@/components/VerifiedRating";
import { LEAD_PERIODS, getLandingOptions, getServiceCounts, leadPeriod, pageOf } from "@/lib/admin-data";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/format";

export const metadata = { title: "Service count" };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ServiceCountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const f = { q: first(sp.q).trim().slice(0, 100), category: first(sp.category), serviceId: first(sp.service), stateId: first(sp.state), cityId: first(sp.city), period: leadPeriod(first(sp.period)) };
  const page = pageOf(sp.page);
  const [{ rows, hasNext }, options] = await Promise.all([getServiceCounts({ ...f, page }), getLandingOptions()]);
  const filtered = !!(f.q || f.category || f.serviceId || f.stateId || f.cityId || f.period !== "all");
  return (
    <>
      <PageTitle title="Service count" sub="Approved photographers. A service counts once it has a published package; the number in brackets is how many of Basic, Standard and Premium are published. Leads count one per visitor, package and channel per day." />
      <form className="mb-4 flex flex-wrap gap-3">
        <input name="q" defaultValue={f.q} className="input sm:max-w-xs" placeholder="Search photographer name…" aria-label="Search photographer name" />
        <select name="category" defaultValue={f.category} aria-label="Category" className="input w-auto">
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
        <select name="service" defaultValue={f.serviceId} aria-label="Service" className="input w-auto">
          <option value="">All services</option>
          {options.services.map((s) => <option key={s.id} value={s.id}>{s.name}{!s.active && " (inactive)"}</option>)}
        </select>
        <select name="state" defaultValue={f.stateId} aria-label="State" className="input w-auto">
          <option value="">All states</option>
          {options.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select name="city" defaultValue={f.cityId} aria-label="City" className="input w-auto">
          <option value="">All cities</option>
          {options.states.map((s) => {
            const list = options.cities.filter((c) => c.stateId === s.id);
            return list.length > 0 && <optgroup key={s.id} label={s.name}>{list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>;
          })}
        </select>
        <select name="period" defaultValue={f.period} aria-label="Lead period" className="input w-auto">
          {Object.entries(LEAD_PERIODS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <button className="btn-outline">Filter</button>
        {filtered && <Link href="/admin/service-count" className="btn-outline">Clear</Link>}
      </form>
      <DataTable head={["Photographer", "Category", "Services", "Filled", "WhatsApp", "Calls", "Last updated", "Joined"]}>
        {rows.length === 0 && <tr><td colSpan={8} className="text-muted">{filtered ? "No photographers match." : "No approved photographers yet."}</td></tr>}
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="font-semibold"><Link href={`/admin/photographers?view=${p.id}&dtab=analytics`} className="hover:text-brand">{p.name}</Link></td>
            <td><CategoryBadge category={p.category} /></td>
            <td>{p.services.length ? p.services.map((s) => `${s.service} (${s.n})`).join(", ") : <span className="text-muted">None published</span>}</td>
            <td className={`whitespace-nowrap ${p.limit !== null && p.services.length > p.limit ? "font-semibold text-danger-strong" : ""}`}>
              {p.services.length} / {p.limit ?? "No limit"}
            </td>
            <td>{p.leads.whatsapp}</td>
            <td>{p.leads.call}</td>
            <td className="whitespace-nowrap">{day(p.updated)}</td>
            <td className="whitespace-nowrap">{day(p.joined)}</td>
          </tr>
        ))}
      </DataTable>
      <Pager path="/admin/service-count" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
