"use client";

import { useSyncExternalStore, type ReactNode } from "react";

// URL params that change which results a listing shows (utm_* and friends do not).
const FILTERED = /[?&](service|state|city|phone|price|level|category|sort|q|page)=[^&]/;
const noop = () => () => {};
const SCRIPT = `var w=document.currentScript.previousElementSibling;if(/[?&](service|state|city|phone|price|level|category|sort|q|page)=[^&]/.test(location.search)){w.children[0].hidden=true;w.children[1].hidden=false}`;

/**
 * Suspense fallback for a listing: the default (unfiltered) results, prerendered, so a plain visit has cards in the first
 * HTML. When the URL carries filters those cards would be wrong, so a skeleton shows instead until the real results
 * stream in. The inline script decides before first paint on a full page load (no flash); the store snapshot does the
 * same for in-app navigations, where inline scripts do not run.
 */
export function DefaultResults({ children, skeleton }: { children: ReactNode; skeleton: ReactNode }) {
  const filtered = useSyncExternalStore(noop, () => FILTERED.test(location.search), () => false);
  return (
    <>
      <div suppressHydrationWarning>
        <div hidden={filtered} suppressHydrationWarning>{children}</div>
        <div hidden={!filtered} suppressHydrationWarning>{skeleton}</div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </>
  );
}
