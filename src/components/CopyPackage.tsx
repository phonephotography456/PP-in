"use client";
import { useState, type ReactNode } from "react";

/** Inside the Copy modal: with more than one published package, asks which one to copy, then shows that prefilled form. */
export function CopyPackage({ sources }: { sources: { label: string; form: ReactNode }[] }) {
  const [picked, setPicked] = useState<number | null>(sources.length === 1 ? 0 : null);
  if (picked === null) {
    return (
      <div>
        <p className="label">Copy from which package?</p>
        <div className="flex flex-wrap gap-2">
          {sources.map((s, i) => <button key={s.label} type="button" className="btn-outline" onClick={() => setPicked(i)}>{s.label}</button>)}
        </div>
      </div>
    );
  }
  return (
    <>
      {sources.length > 1 && <button type="button" className="mb-3 text-sm text-muted underline underline-offset-4" onClick={() => setPicked(null)}>Copy from a different package</button>}
      {sources[picked].form}
    </>
  );
}
