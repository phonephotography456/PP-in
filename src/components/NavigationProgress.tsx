"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Thin top bar that starts the moment an in-site link is clicked and finishes when the new URL arrives, so a click is
 * never silent while the next page is fetched. Next.js has no router events, hence the capture-phase click listener.
 */
export function NavigationProgress() {
  const url = `${usePathname()}?${useSearchParams()}`;
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const last = useRef(url);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return; // same page or #hash only
      clearTimeout(timer.current);
      setState("running");
      timer.current = setTimeout(() => setState("idle"), 15000); // never stay stuck if the navigation fails
    };
    // Filter forms (GET, next/form) navigate client-side too.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (e.defaultPrevented || (form.method || "get").toLowerCase() !== "get") return;
      const to = new URL(form.action, location.href);
      if (to.origin !== location.origin) return;
      to.search = new URLSearchParams([...new FormData(form)].filter((p): p is [string, string] => typeof p[1] === "string")).toString();
      if (to.pathname === location.pathname && to.search === location.search) return;
      clearTimeout(timer.current);
      setState("running");
      timer.current = setTimeout(() => setState("idle"), 15000);
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  useEffect(() => {
    if (last.current === url) return;
    last.current = url;
    clearTimeout(timer.current);
    setState("done");
    timer.current = setTimeout(() => setState("idle"), 300);
  }, [url]);

  if (state === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div className={`h-full bg-price shadow-[0_0_8px_var(--color-price)] ${state === "running" ? "nav-progress-run" : "w-full opacity-0 transition-opacity duration-300"}`} />
    </div>
  );
}
