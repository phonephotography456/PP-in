"use client";

import { useState, useTransition, type ReactNode } from "react";
import { moreReviews } from "@/app/(site)/phone-photographers/p/[slug]/actions";
import type { PublicReview } from "@/lib/public";
import { ReviewItem } from "./ReviewItem";

/** The newest reviews arrive as server-rendered children; older ones are fetched 20 at a time. */
export function ReviewList({ photographerId, serviceId, total, shown, last, children }: {
  photographerId: string; serviceId: string; total: number; shown: number; last: { at: string; id: string }; children: ReactNode;
}) {
  const [older, setOlder] = useState<PublicReview[]>([]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const count = shown + older.length;

  const load = () => start(async () => {
    setError(false);
    const cursor = older[older.length - 1] ?? last;
    const next = await moreReviews(photographerId, serviceId, cursor.at, cursor.id).catch(() => null);
    if (!next) return setError(true);
    start(() => {
      setOlder((list) => [...list, ...next.items]);
      if (!next.hasMore) setDone(true);
    });
  });

  return (
    <>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {children}
        {older.map((r) => <ReviewItem key={r.id} r={r} />)}
      </ul>
      {total > shown && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted" aria-live="polite">Showing {count} of {Math.max(total, count)} reviews.</p>
          {!done && count < total && <button type="button" className="btn-outline" onClick={load} disabled={pending}>{pending ? "Loading…" : "Load more reviews"}</button>}
          {error && <p className="text-sm text-brand" role="alert">Could not load more reviews. Please try again.</p>}
        </div>
      )}
    </>
  );
}
