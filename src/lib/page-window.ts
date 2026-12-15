/** Page numbers to show: first, last and the neighbours of `page`; null = an omitted range (never just one page). */
export function pageWindow(page: number, pages: number): (number | null)[] {
  const keep = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return keep.flatMap((n, i) => {
    const gap = n - (keep[i - 1] ?? 0);
    return gap === 1 ? [n] : gap === 2 ? [n - 1, n] : [null, n];
  });
}
