"use client";
import { useState } from "react";
import { FieldError } from "./PanelForm";

/**
 * Compact list of YouTube links: starts with the saved ones (or one empty box), "+ Add another video" adds a box up to
 * `names.length`, ✕ removes one. Boxes are submitted as names[0], names[1], ... in order.
 */
export function VideoLinksField({ names, defaultValues }: { names: readonly string[]; defaultValues: string[] }) {
  const [rows, setRows] = useState(() => (defaultValues.length ? defaultValues : [""]).slice(0, names.length));
  const set = (i: number, v: string) => setRows((cur) => cur.map((x, j) => (j === i ? v : x)));
  const remove = (i: number) => setRows((cur) => (cur.length > 1 ? cur.filter((_, j) => j !== i) : [""]));

  return (
    <div>
      <p className="label">YouTube videos</p>
      <ul className="grid gap-2">
        {rows.map((v, i) => (
          <li key={i}>
            <div className="flex items-center gap-2">
              <input name={names[i]} type="url" maxLength={300} value={v} onChange={(e) => set(i, e.target.value)}
                placeholder="https://youtube.com/watch?v=..." aria-label={`Video ${i + 1}`} className="input" />
              <button type="button" aria-label={`Remove video ${i + 1}`} onClick={() => remove(i)}
                className="grid h-10 w-10 shrink-0 place-items-center text-muted hover:text-danger-strong">✕</button>
            </div>
            <FieldError name={names[i]} />
          </li>
        ))}
      </ul>
      {rows.length < names.length && (
        <button type="button" onClick={() => setRows((cur) => [...cur, ""])} className="mt-2 text-sm font-semibold underline underline-offset-4">
          + Add another video
        </button>
      )}
    </div>
  );
}
