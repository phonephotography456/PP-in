import Link from "next/link";
import { Suspense } from "react";
import { FiltersBar, FiltersFallback } from "./FiltersBar";
import type { SP } from "./Listing";
import type { Values } from "./SearchFilters";

/** Filter sidebar of the service pages, pre-filled with what the page is about; changing that opens the matching page. */
export function ServiceFilters({ path, page, searchParams, byCategory }: { path: string; page: Values; searchParams: SP; byCategory?: boolean }) {
  return (
    <aside className="lg:sticky lg:top-24 lg:self-start">
      <div className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <p className="font-bold">Filters</p>
          <Link href={path} className="text-sm font-semibold underline">Reset</Link>
        </div>
        <Suspense fallback={<FiltersFallback vertical byCategory={byCategory} action={path} page={page} />}>
          <FiltersBar vertical byCategory={byCategory} action={path} page={page} searchParams={searchParams} />
        </Suspense>
      </div>
    </aside>
  );
}
