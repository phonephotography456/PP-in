"use client";

import { useLinkStatus } from "next/link";

/**
 * Render inside a <Link> that is stretched over a card (`after:absolute after:inset-0`): from the click until the next
 * page is ready, dim the card and show a spinner, so the click is acknowledged at once instead of the page freezing.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" aria-label="Opening" className="absolute inset-0 z-20 grid place-items-center bg-canvas/70">
      <span className="h-8 w-8 animate-spin rounded-full border-4 border-line border-t-ink" />
    </span>
  );
}
