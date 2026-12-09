import Link from "next/link";

type Params = Record<string, string | string[] | undefined>;

/** Previous / Next links for an admin list. Keeps every other query-string filter; `key` is the page parameter. */
export function Pager({ path, sp, page, hasNext, param = "page" }: { path: string; sp: Params; page: number; hasNext: boolean; param?: string }) {
  if (page === 1 && !hasNext) return null;
  const href = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (k !== param && typeof v === "string" && v) q.set(k, v);
    if (n > 1) q.set(param, String(n));
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
      {page > 1 ? <Link href={href(page - 1)} className="btn-outline btn-sm">← Previous</Link> : <span />}
      <span className="text-muted">Page {page}</span>
      {hasNext ? <Link href={href(page + 1)} className="btn-outline btn-sm">Next →</Link> : <span />}
    </nav>
  );
}
