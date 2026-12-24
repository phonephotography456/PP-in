import Link from "next/link";
import { JsonLd } from "./JsonLd";
import { PackageCard } from "./PackageCard";
import { PhotographerCard } from "./PhotographerCard";
import { CATEGORIES, PRICE_RANGES } from "@/lib/format";
import { PAGE_SIZE, listPhotographers, searchPackages, type Filters } from "@/lib/public";
import { listItemJsonLd } from "@/lib/jsonld";
import { isFiltered } from "@/lib/seo";
import { pageWindow } from "@/lib/page-window";
import { canonicalUrl } from "@/lib/site";
import { parsePage } from "@/lib/query-variant";

export type SP = Promise<Record<string, string | string[] | undefined>>;
/** No URL filters: lets a Suspense fallback render the default (unfiltered) results from the cache, ahead of the request-time render. */
export const NO_PARAMS: SP = Promise.resolve({});
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export async function readFilters(searchParams: SP, force: Filters = {}): Promise<Filters & { page: number }> {
  const sp = await searchParams;
  return {
    service: one(sp.service), state: one(sp.state), city: one(sp.city), phone: one(sp.phone),
    price: one(sp.price), level: one(sp.level), q: one(sp.q), sort: one(sp.sort) === "price" ? "price" : undefined,
    page: parsePage(one(sp.page)), ...force,
  };
}

const SORTS = [[undefined, "Recommended"], ["price", "Price: low to high"]] as const;

const grid = (inline: boolean) => `mt-4 grid gap-5 sm:grid-cols-2 ${inline ? "xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"}`;

export function Empty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="card mx-auto max-w-lg p-10 text-center">
      <p className="text-lg font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </div>
  );
}

/** Link to page n of `basePath`, keeping the other query params. */
function pageHref(basePath: string, query: Record<string, string | undefined>, n: number) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v && k !== "page") q.set(k, v);
  if (n > 1) q.set("page", String(n));
  const qs = q.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function Pagination({ basePath, query, page, total }: { basePath: string; query: Record<string, string | undefined>; page: number; total: number }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return null;
  const rel = Object.entries(query).some(([k, v]) => v && k !== "page") ? "nofollow" : undefined; // faceted pages keep crawl equity on the canonical URL
  const cls = (on: boolean) => `grid h-9 min-w-9 place-items-center rounded-md border px-3 text-sm font-semibold ${on ? "border-ink bg-ink text-on-brand" : "border-line hover:border-ink"}`;
  return (
    <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-2">
      {page > 1 && <Link rel={rel} href={pageHref(basePath, query, page - 1)} className={cls(false)}>Previous</Link>}
      {pageWindow(page, pages).map((n, i) => n === null
        ? <span key={`gap${i}`} aria-hidden className="px-1 text-muted">…</span>
        : <Link key={n} rel={rel} href={pageHref(basePath, query, n)} aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined} className={cls(n === page)}>{n}</Link>
      )}
      {page < pages && <Link rel={rel} href={pageHref(basePath, query, page + 1)} className={cls(false)}>Next</Link>}
    </nav>
  );
}

/** Landing pages: price="lp" in the URL means "this page's own budget" (exact bounds are never taken from the URL). */
export const PAGE_BUDGET = "lp";

/**
 * Paginated package grid for search / service / landing pages. Filters come from the URL. `defaults` (landing pages)
 * apply until the visitor changes a filter; null = the page's filters match nothing (inactive master data).
 */
export async function PackageResults({ searchParams, basePath = "/search", force, defaults, inline = false }: { searchParams: SP; basePath?: string; force?: Filters; defaults?: Filters | null; inline?: boolean }) {
  const { page, ...url } = await readFilters(searchParams, force);
  // Sorting alone is not a filter change: a landing page keeps its own filters.
  const custom = defaults === undefined || isFiltered({ ...url, sort: undefined });
  let f: Filters | null = custom ? url : defaults;
  if (f && !custom) f = { ...f, sort: url.sort };
  if (f && defaults && f.price === PAGE_BUDGET) f = { ...f, price: undefined, minPrice: defaults.minPrice, maxPrice: defaults.maxPrice };
  const { items, total } = f ? await searchPackages(f, { page }) : { items: [], total: 0 };
  if (!items.length) {
    return (
      <div className={inline ? "py-10" : "container-page py-16"}>
        <Empty title="No packages match these filters" hint="Try another city, price range or service." />
      </div>
    );
  }
  // Pagination keeps the visitor's own URL filters only (a landing page's defaults stay implicit).
  const query: Record<string, string | undefined> = custom ? Object.fromEntries(Object.entries(url).filter((e): e is [string, string] => typeof e[1] === "string")) : { sort: url.sort };
  // Whatever the page itself fixes is in its path, not in the query.
  for (const [k, v] of Object.entries(force ?? {})) if (v) delete query[k];
  return (
    <section className={inline ? "" : "container-page pt-10"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{total} {total === 1 ? "package" : "packages"}</p>
        <nav aria-label="Sort" className="flex gap-3 text-sm">
          {SORTS.map(([sort, label]) => (
            <Link key={label} href={pageHref(basePath, { ...query, sort }, 1)} rel="nofollow" scroll={false}
              aria-current={url.sort === sort ? "true" : undefined} className={url.sort === sort ? "font-bold underline" : "text-muted hover:underline"}>{label}</Link>
          ))}
        </nav>
      </div>
      <div className={grid(inline)}>{items.map((k) => <PackageCard key={k.id} pkg={k} />)}</div>
      <Pagination basePath={basePath} query={query} page={page} total={total} />
    </section>
  );
}

/** @id of a location page's photographer list; the page's CollectionPage points at it as mainEntity. */
export const itemListId = (path: string) => `${canonicalUrl(path)}#itemlist`;

/** Paginated photographer grid for the /phone-photographers/... listing pages. Level, phone and price filters come from the URL (sidebar form). */
export async function PhotographerResults({ filters, searchParams, basePath }: { filters: { state?: string; city?: string; service?: string }; searchParams: SP; basePath: string }) {
  const [{ page, phone, price }, sp] = await Promise.all([readFilters(searchParams), searchParams]);
  // Only known levels and price ranges reach the query, so junk in the URL cannot fill the cache.
  const category = CATEGORIES.find((c) => c === one(sp.category));
  const priceId = PRICE_RANGES.find((r) => r.id === price)?.id;
  const { items, total } = await listPhotographers({ ...filters, category, phone, price: priceId }, page);
  return (
    <>
      {items.length ? (
        <>
          <JsonLd data={{ "@type": "ItemList", "@id": itemListId(basePath), numberOfItems: total, itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: (page - 1) * PAGE_SIZE + i + 1, name: p.name, url: canonicalUrl(`/phone-photographers/p/${p.slug}`), item: listItemJsonLd(p) })) }} />
          <p className="text-sm text-muted">{total} {total === 1 ? "photographer" : "photographers"}</p>
          <div className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{items.map((p, i) => <PhotographerCard key={p.slug} p={p} service={filters.service} priority={i === 0} />)}</div>
          <Pagination basePath={basePath} query={{ category, phone, price: priceId }} page={page} total={total} />
        </>
      ) : <Empty title="No photographers found here yet" hint="Check back soon, or browse another location or service." />}
    </>
  );
}
