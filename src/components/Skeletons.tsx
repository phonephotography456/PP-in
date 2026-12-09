/** Placeholders shown instantly while a page or grid streams in. Same shape as the real thing, so nothing jumps. */
export function CardGridSkeleton({ count = 6, inline = false }: { count?: number; inline?: boolean }) {
  return (
    <div role="status" aria-label="Loading" data-loading className={`mt-4 grid animate-pulse gap-5 sm:grid-cols-2 ${inline ? "xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-line bg-canvas">
          <div className="aspect-[16/9] bg-line" />
          <div className="px-5 pb-5">
            <div className="-mt-9 h-[72px] w-[72px] rounded-full border-4 border-canvas bg-line" />
            <div className="mt-3 h-5 w-2/3 rounded bg-line" />
            <div className="mt-3 h-4 w-1/3 rounded bg-line" />
            <div className="mt-4 h-5 w-1/2 rounded bg-line" />
            <div className="mt-5 grid grid-cols-2 gap-3"><div className="h-10 rounded-xl bg-line" /><div className="h-10 rounded-xl bg-line" /></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Whole-page placeholder for navigations (app/(site)/loading.tsx): banner block, heading, card grid. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading" data-loading className="animate-pulse">
      <div className="h-48 bg-line sm:h-72" />
      <div className="container-page py-8">
        <div className="h-8 w-64 max-w-full rounded bg-line" />
        <div className="mt-3 h-4 w-96 max-w-full rounded bg-line" />
        <CardGridSkeleton count={3} />
      </div>
    </div>
  );
}
