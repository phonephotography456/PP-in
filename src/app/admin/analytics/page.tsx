import Link from "next/link";
import { DataTable, PageTitle, Stat } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { CategoryBadge } from "@/components/VerifiedRating";
import { ANALYTICS_SORTS, analyticsSort, getAnalytics, pageOf, validDay } from "@/lib/admin-data";

export const metadata = { title: "Analytics" };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const num = (n: number) => n.toLocaleString("en-IN");

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const f = { q: first(sp.q).trim().slice(0, 100), sort: analyticsSort(first(sp.sort)), from: validDay(first(sp.from)), to: validDay(first(sp.to)) };
  const page = pageOf(sp.page);
  const { rows, hasNext, totals } = await getAnalytics({ ...f, page });
  const filtered = !!(f.q || f.from || f.to || f.sort !== "total");
  const preset = (label: string, days: number) => {
    const q = new URLSearchParams({ from: daysAgo(days), to: istToday(), sort: f.sort });
    if (f.q) q.set("q", f.q);
    return <Link key={label} href={`/admin/analytics?${q}`} className="btn-outline btn-sm">{label}</Link>;
  };
  return (
    <>
      <PageTitle title="Analytics" sub="Approved photographers. Impressions = listing card seen + profile page opened, counted once per visitor per day. Calls and messages (WhatsApp) = confirmed contacts. Impressions start from the day tracking went live; dates are India time." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Impressions" value={num(totals.listing + totals.profile)} />
        <Stat label="Calls" value={num(totals.calls)} />
        <Stat label="Messages" value={num(totals.messages)} />
        <Stat label="Total" value={num(totals.listing + totals.profile + totals.calls + totals.messages)} />
      </div>
      <form className="mb-2 flex flex-wrap items-end gap-3">
        <input name="q" defaultValue={f.q} className="input sm:max-w-xs" placeholder="Search photographer name…" aria-label="Search photographer name" />
        <select name="sort" defaultValue={f.sort} aria-label="Sort by" className="input w-auto">
          {Object.entries(ANALYTICS_SORTS).map(([k, label]) => <option key={k} value={k}>{k === "name" ? label : `Sort: ${label}`}</option>)}
        </select>
        <label className="text-sm text-muted">From <input type="date" name="from" defaultValue={f.from} className="input ml-1 w-auto" /></label>
        <label className="text-sm text-muted">To <input type="date" name="to" defaultValue={f.to} className="input ml-1 w-auto" /></label>
        <button className="btn-outline">Apply</button>
        {filtered && <Link href="/admin/analytics" className="btn-outline">Clear</Link>}
      </form>
      <div className="mb-4 flex flex-wrap gap-2">{preset("Last 7 days", 6)}{preset("Last 30 days", 29)}</div>
      <DataTable head={["Photographer", "Category", "Listing views", "Profile views", "Impressions", "Calls", "Messages", "Total"]}>
        {rows.length === 0 && <tr><td colSpan={8} className="text-muted">{filtered ? "No photographers match." : "No approved photographers yet."}</td></tr>}
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="font-semibold"><Link href={`/admin/photographers?view=${p.id}&dtab=analytics`} className="hover:text-brand">{p.name}</Link></td>
            <td><CategoryBadge category={p.category} /></td>
            <td>{num(p.listing)}</td>
            <td>{num(p.profile)}</td>
            <td className="font-semibold">{num(p.listing + p.profile)}</td>
            <td>{num(p.calls)}</td>
            <td>{num(p.messages)}</td>
            <td className="font-semibold">{num(p.listing + p.profile + p.calls + p.messages)}</td>
          </tr>
        ))}
      </DataTable>
      <Pager path="/admin/analytics" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
