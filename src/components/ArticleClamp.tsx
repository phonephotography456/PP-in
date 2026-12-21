"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const LINES_BELOW_CARD = 4;
const PHONE_WORDS = 200;

/** Viewport-bottom (px) of the nth word of the article text outside `skip`, or null when the text has fewer words. */
function bottomOfWord(root: HTMLElement, skip: HTMLElement | null, n: number): number | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (t) => (skip?.contains(t) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (const m of text.matchAll(/\S+/g)) {
      if (++seen < n) continue;
      const range = document.createRange();
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = range.getClientRects();
      return rects.length ? rects[rects.length - 1].bottom : null;
    }
  }
  return null;
}

/**
 * Collapsed article: shows the text beside the Quick Facts card, then LINES_BELOW_CARD lines under it (the first overlaps the card margin; the last two fade out), then a
 * centred "Read more" button. The whole text is always in the HTML (it is only clipped), so crawlers and LLMs read it all.
 * The clip height follows the card's real height, so it is measured; the CSS max-height is the pre-hydration fallback.
 */
export function ArticleClamp({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (open) {
      el.style.maxHeight = "none";
      return;
    }
    const fit = () => {
      if (!matchMedia("(min-width:1024px)").matches) {
        // Phone: card on top, then the article up to PHONE_WORDS words (card text is not counted).
        const bottom = bottomOfWord(el, card.current, PHONE_WORDS);
        const max = bottom === null ? null : Math.ceil(bottom - el.getBoundingClientRect().top);
        el.style.maxHeight = max === null ? "none" : `${max}px`;
        setOverflows(max !== null && el.scrollHeight > max + 1);
        return;
      }
      const lineHeight = parseFloat(getComputedStyle(el.querySelector(".rich p") ?? el).lineHeight) || 28;
      const c = card.current;
      const cardSpace = c && c.offsetHeight ? c.offsetHeight + parseFloat(getComputedStyle(c).marginBottom) : 0;
      const max = Math.ceil(cardSpace + LINES_BELOW_CARD * lineHeight);
      el.style.maxHeight = `${max}px`;
      setOverflows(el.scrollHeight > max + 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    if (card.current) ro.observe(card.current);
    return () => ro.disconnect();
  }, [open]);

  return (
    <>
      <div
        ref={box}
        className={`flow-root relative max-h-[44rem] overflow-clip ${open ? "" : "[mask-image:linear-gradient(to_bottom,black_calc(100%-5rem),rgba(0,0,0,0.15)_calc(100%-1rem),transparent)]"}`}
      >
        {aside && <div ref={card} className="mb-8 empty:hidden lg:float-right lg:mb-6 lg:ml-12 lg:w-[380px]">{aside}</div>}
        {children}
      </div>
      {!open && overflows && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setOpen(true)}
            className="cursor-pointer bg-black px-10 py-3.5 text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Read more
          </button>
        </div>
      )}
    </>
  );
}
