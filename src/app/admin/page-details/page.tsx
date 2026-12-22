import Link from "next/link";
import { PageDetailsRow } from "@/components/PageDetailsRow";
import { PageTitle } from "@/components/PanelUI";
import { Pager } from "@/components/Pager";
import { getPageDetails, pageOf } from "@/lib/admin-data";
import { EDITABLE_PAGES, hasContent } from "@/lib/page-seo";
import { getSitemapData } from "@/lib/sitemap-data";

export const metadata = { title: "Page Details" };
// Reads request params and live data: render per request instead of prerendering a shell.
export const instant = false;

const PER_PAGE = 25;
const TABS = [["main", "Main pages"], ["services", "Services"], ["states", "States"], ["cities", "Cities"], ["state-service", "State + service"], ["city-service", "City + service"]] as const;
/** Not listed: /search is never indexed, and blog pages are managed with the blog. */
const UNLISTED: string[] = ["/search", "/blog"];

type Row = { path: string; label: string };

/** Every page with listings (from the sitemap data), including those not yet indexable: writing their copy is what qualifies them. */
export default async function PageDetailsAdmin({ searchParams }: PageProps<"/admin/page-details">) {
  const sp = await searchParams;
  const [{ edits, written, faqs, serviceList, stateList, cityList }, live] = await Promise.all([getPageDetails(), getSitemapData()]);

  const serviceBy = new Map(serviceList.map((x) => [x.slug, x]));
  const stateBy = new Map(stateList.map((x) => [x.slug, x]));
  const cityBy = new Map(cityList.map((x) => [`${x.state}/${x.slug}`, x]));
  const row = (path: string, service?: string, state?: string, city?: string): Row => {
    const s = service ? serviceBy.get(service) : undefined;
    const place = city ? cityBy.get(`${state}/${city}`) : state ? stateBy.get(state) : undefined;
    return { path, label: [s?.name, place?.name].filter(Boolean).join(" in ") || path };
  };
  const location = (path: string) => `/phone-photographers/${path}`;
  const rows: Record<(typeof TABS)[number][0], Row[]> = {
    main: EDITABLE_PAGES.filter((p) => !UNLISTED.includes(p.path)).map((p) => ({ path: p.path, label: p.label })),
    services: live.services.map(({ path }) => row(`/services/${path}`, path)),
    states: live.states.map(({ path }) => row(location(path), undefined, path)),
    cities: live.cities.map(({ path }) => { const [state, city] = path.split("/"); return row(location(path), undefined, state, city); }),
    "state-service": live.stateServices.map(({ path }) => { const [state, service] = path.split("/"); return row(location(path), service, state); }),
    "city-service": live.cityServices.map(({ path }) => { const [state, city, service] = path.split("/"); return row(location(path), service, state, city); }),
  };

  const tab = TABS.find(([key]) => key === sp.tab)?.[0] ?? "main";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase().slice(0, 80) : "";
  const words = q.split(/\s+/).filter(Boolean);
  const found = rows[tab]
    .filter((r) => { const text = `${r.label} ${r.path}`.toLowerCase(); return words.every((w) => text.includes(w)); })
    .sort((a, b) => (tab === "main" ? 0 : a.path.localeCompare(b.path)));
  const page = pageOf(sp.page);

  return (
    <>
      <PageTitle title="Page Details" sub="H1, text under it, title and meta description of public pages." />
      <nav aria-label="Page type" className="flex flex-wrap gap-2 text-sm">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`/admin/page-details?tab=${key}`} aria-current={key === tab ? "page" : undefined}
            className={`rounded-md border px-3 py-1.5 font-semibold ${key === tab ? "border-ink bg-ink text-on-brand" : "border-line hover:border-ink"}`}>{label} ({rows[key].length})</Link>
        ))}
      </nav>
      <form key={tab} action="/admin/page-details" className="mt-4 flex flex-wrap items-center gap-3">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={q} aria-label="Search pages" className="input min-w-0 flex-1" placeholder="Search, e.g. bangalore bike" />
        <button type="submit" className="btn-outline btn-sm">Search</button>
      </form>
      {found.length === 0 ? <p className="card mt-4 p-4 text-sm text-muted">No page found.</p> : (
        <ul className="mt-4 space-y-2">
          {found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((r) => <PageDetailsRow key={r.path} {...r} edits={edits.get(r.path)} written={hasContent(r.path) ? written.has(r.path) : undefined} hasFaqs={hasContent(r.path) ? faqs.has(r.path) : undefined} />)}
        </ul>
      )}
      <Pager path="/admin/page-details" sp={sp} page={page} hasNext={found.length > page * PER_PAGE} />
    </>
  );
}
