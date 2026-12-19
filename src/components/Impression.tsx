"use client";

import { useEffect, useRef } from "react";

type Kind = "listing" | "profile";

const pending: Record<Kind, Set<string>> = { listing: new Set(), profile: new Set() };
const sent = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let hooked = false;

/** Sends the queued impressions, one request per kind. sendBeacon survives page unload; tracking never affects the page. */
function flush() {
  clearTimeout(timer);
  timer = undefined;
  for (const kind of ["listing", "profile"] as const) {
    if (pending[kind].size === 0) continue;
    const slugs = [...pending[kind]];
    pending[kind].clear();
    try {
      navigator.sendBeacon?.("/api/impression", new Blob([JSON.stringify({ kind, slugs })], { type: "application/json" }));
    } catch {
      // tracking must never break the page
    }
  }
}

function queue(kind: Kind, slug: string) {
  const key = `${kind}|${slug}`;
  if (sent.has(key)) return;
  sent.add(key);
  pending[kind].add(slug);
  if (!hooked) {
    hooked = true;
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  }
  timer ??= setTimeout(flush, 1500); // cards scrolled into view together go out as one request
}

/**
 * Counts one impression: `listing` once the card is at least half visible (place inside the relatively positioned
 * card), `profile` when the page opens. Repeats on one page load are ignored; the server dedups per visitor per day.
 */
export function Impression({ slug, kind }: { slug: string; kind: Kind }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (kind === "profile" || !ref.current || !("IntersectionObserver" in window)) {
      queue(kind, slug);
      return;
    }
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      queue(kind, slug);
      io.disconnect();
    }, { threshold: 0.5 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [kind, slug]);
  return kind === "listing" ? <span ref={ref} aria-hidden className="pointer-events-none absolute inset-0" /> : null;
}
