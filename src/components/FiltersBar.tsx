import { SearchFilters, type Budget, type Values } from "./SearchFilters";
import { one, readFilters, type SP } from "./Listing";
import { getFilterOptions } from "@/lib/public";
import { isFiltered } from "@/lib/seo";

/** The budget's numbers only (part of the cache key); no budget = the shared cache entry. */
const bounds = (b?: Budget | null) => (b ? { min: b.min, max: b.max } : undefined);

/**
 * Search filters pre-filled from the URL (search params make it request-time, so callers wrap it in Suspense).
 * `defaults` (landing pages) pre-fill the form while the URL has no filters; `budget` labels the page's own price range.
 */
export async function FiltersBar({ action, searchParams, vertical, fixedService, defaults, budget, page, byCategory }: { byCategory?: boolean; action: string; searchParams: SP; vertical?: boolean; fixedService?: string; page?: Values; defaults?: Values; budget?: Budget | null }) {
  const [options, f, sp] = await Promise.all([getFilterOptions(bounds(budget)), readFilters(searchParams), searchParams]);
  const values = defaults && !isFiltered({ ...f, sort: undefined }) ? defaults : { service: f.service, state: f.state, city: f.city, phone: f.phone, price: f.price, level: f.level, ...(byCategory && { category: one(sp.category) }), ...page };
  // Keyed by the URL values so the form resets when navigation changes them.
  return <SearchFilters key={JSON.stringify(values)} toPages={!!page} byCategory={byCategory} action={action} options={options} vertical={vertical} fixedService={fixedService} values={values} budget={budget} />;
}

/** Same form with no URL values (only the landing page defaults, if any): Suspense fallback. */
export async function FiltersFallback({ action, vertical, fixedService, defaults, budget, page, byCategory }: { byCategory?: boolean; action: string; vertical?: boolean; fixedService?: string; page?: Values; defaults?: Values; budget?: Budget | null }) {
  return <SearchFilters byCategory={byCategory} action={action} options={await getFilterOptions(bounds(budget))} vertical={vertical} fixedService={fixedService} values={page ?? defaults} toPages={!!page} budget={budget} />;
}
