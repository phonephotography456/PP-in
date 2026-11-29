"use client";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Lets at most `max` checkboxes named `name` inside it be ticked: once the limit is reached the unticked ones are
 * disabled until one is unticked. Boxes that were already disabled (e.g. deactivated models) are left alone.
 * The server checks the same limit; this only stops extra ticks in the browser.
 */
export function CheckboxLimit({ name, max, className, children }: { name: string; max: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const apply = () => {
    const boxes = Array.from(ref.current?.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`) ?? []);
    const full = boxes.filter((b) => b.checked).length >= max;
    for (const b of boxes) {
      if (b.disabled && b.dataset.capped !== "1") continue; // disabled for another reason
      const cap = full && !b.checked;
      b.disabled = cap;
      if (cap) b.dataset.capped = "1";
      else delete b.dataset.capped;
    }
  };
  useEffect(apply);
  return <div ref={ref} className={className} onChange={apply}>{children}</div>;
}
