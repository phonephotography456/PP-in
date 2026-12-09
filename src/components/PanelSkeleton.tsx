/** Placeholder shown while a panel page streams in: keeps the page frame steady instead of a bare "Loading…" line. */
export function PanelSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="h-7 w-48 rounded-lg bg-line" />
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-20 rounded-xl bg-line" />)}
      </div>
      <div className="mt-6 h-64 rounded-xl bg-line" />
    </div>
  );
}
