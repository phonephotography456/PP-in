"use client";
import { useEffect, useState } from "react";
import { findPhotographers } from "@/app/admin/actions";

type Option = { id: string; name: string };

/** Photographer <select> filled by a server-side name search, so a form never loads every photographer. */
export function PhotographerPicker({ name, selected, approvedOnly = false, any, required }: { name: string; selected?: Option | null; approvedOnly?: boolean; any: string; required?: boolean }) {
  const [q, setQ] = useState("");
  const [value, setValue] = useState(selected?.id ?? "");
  const [chosen, setChosen] = useState<Option | null>(selected ?? null);
  const [found, setFound] = useState<{ options: Option[]; more: boolean }>({ options: [], more: false });

  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = await findPhotographers(q, approvedOnly).catch(() => null);
      if (live && r) setFound(r);
    }, q ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, approvedOnly]);

  const options = chosen && !found.options.some((o) => o.id === chosen.id) ? [chosen, ...found.options] : found.options;
  return (
    <div className="grid gap-2">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name to search" aria-label={`Search photographers for ${any}`} className="input" />
      <select name={name} value={value} required={required} aria-label={any} className="input"
        onChange={(e) => { setValue(e.target.value); setChosen(options.find((o) => o.id === e.target.value) ?? null); }}>
        <option value="" disabled={required}>{any}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      {found.more && <p className="text-xs text-muted" aria-live="polite">First {found.options.length} matches. Type more of the name to narrow.</p>}
    </div>
  );
}
