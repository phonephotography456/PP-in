"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PageSkeleton } from "./Skeletons";

const SAFETY_MS = 15000; // never stay stuck if a navigation fails

/**
 * Makes every in-site click look like an instant page change, whatever the network or server does:
 *  - the moment a link to another page is clicked, a skeleton of the destination covers the page (below the header), so
 *    the visitor is "already there" while the real page is fetched (Next.js has no router events and cannot show its own
 *    loading.tsx before the route is known, hence the capture-phase click listener);
 *  - the cover goes as soon as the destination page has rendered (its own skeletons take over, each section filling in as
 *    it loads); a thin red bar runs at the top from the click until no skeleton is visible any more;
 *  - filter forms and same-page query changes get the bar only, because their results area has its own skeleton.
 */
export function NavigationProgress() {
  const url = `${usePathname()}?${useSearchParams()}`;
  const [bar, setBar] = useState<"idle" | "running" | "done">("idle");
  const [cover, setCover] = useState(false);
  const last = useRef(url);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);

  useEffect(() => {
    const start = (withCover: boolean) => {
      clearTimeout(timer.current);
      busy.current = true;
      setBar("running");
      setCover(withCover);
      timer.current = setTimeout(finish, SAFETY_MS);
    };
    const finish = () => {
      clearTimeout(timer.current);
      busy.current = false;
      setCover(false);
      setBar("done");
      timer.current = setTimeout(() => setBar("idle"), 300);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return; // same page or #hash only
      const newPage = a.pathname !== location.pathname;
      // The short loading skeleton would clamp a deep scroll position, so Next.js would not scroll up and the new page
      // would open at its footer. Go to the top now; the cover hides the jump.
      if (newPage) window.scrollTo({ top: 0, behavior: "instant" });
      start(newPage);
    };
    // Filter forms (GET, next/form) navigate client-side too.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (e.defaultPrevented || (form.method || "get").toLowerCase() !== "get") return;
      const to = new URL(form.action, location.href);
      if (to.origin !== location.origin) return;
      to.search = new URLSearchParams([...new FormData(form)].filter((p): p is [string, string] => typeof p[1] === "string")).toString();
      if (to.pathname === location.pathname && to.search === location.search) return;
      start(false);
    };
    // Watches for the end of a navigation: URL changed and no skeleton (other than our own cover) is visible any more.
    let clean = 0;
    const poll = setInterval(() => {
      if (!busy.current || last.current === urlNow.current) return;
      const loading = [...document.querySelectorAll("[data-loading]")].some((el) => !el.closest("[data-nav-cover]") && el.checkVisibility());
      clean = loading ? 0 : clean + 1;
      if (clean < 2) return; // two clean checks in a row: no gap between a skeleton and its content
      clean = 0;
      last.current = urlNow.current;
      finish();
    }, 100);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      clearInterval(poll);
      clearTimeout(timer.current);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  // The new URL means the destination page has been rendered up to its own skeletons (loading.tsx / Suspense), which are
  // more accurate than our generic cover: drop the cover now, so the filters, heading etc. show as soon as they are
  // ready. Only the bar keeps running, until the page has no skeleton left.
  useEffect(() => {
    if (busy.current && url !== last.current) setCover(false);
  }, [url]);

  // Latest URL for the poller above (it is created once, so it cannot close over `url`).
  const urlNow = useRef(url);
  urlNow.current = url;

  return (
    <>
      {cover && (
        <div data-nav-cover aria-hidden className="fixed inset-0 z-20 overflow-hidden bg-canvas pt-16">
          <PageSkeleton />
        </div>
      )}
      {bar !== "idle" && (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
          <div className={`h-full bg-price shadow-[0_0_8px_var(--color-price)] ${bar === "running" ? "nav-progress-run" : "w-full opacity-0 transition-opacity duration-300"}`} />
        </div>
      )}
    </>
  );
}
