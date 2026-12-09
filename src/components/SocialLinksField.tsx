"use client";

import { useState } from "react";
import { SOCIAL_MAX, type SocialLink } from "@/lib/footer";

/** Editable list of footer social links (name + URL, add / remove). Submits the list as JSON in the hidden `name` field. */
export function SocialLinksField({ name, defaultLinks }: { name: string; defaultLinks: SocialLink[] }) {
  const [links, setLinks] = useState<SocialLink[]>(defaultLinks);
  const set = (i: number, patch: Partial<SocialLink>) => setLinks((l) => l.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(links)} />
      <ul className="space-y-2">
        {links.map((l, i) => (
          <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[10rem_1fr_auto]">
            <input aria-label={`Link ${i + 1} name`} value={l.label} maxLength={40} onChange={(e) => set(i, { label: e.target.value })} className="input" placeholder="Instagram" />
            <input aria-label={`Link ${i + 1} URL`} value={l.url} maxLength={2000} onChange={(e) => set(i, { url: e.target.value })} className="input col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" placeholder="https://instagram.com/yourpage" inputMode="url" />
            <button type="button" onClick={() => setLinks((x) => x.filter((_, n) => n !== i))} className="btn-outline btn-sm" aria-label={`Remove link ${i + 1}`}>Remove</button>
          </li>
        ))}
      </ul>
      {links.length === 0 && <p className="text-sm text-muted">No social links: the footer shows none.</p>}
      {links.length < SOCIAL_MAX && (
        <button type="button" onClick={() => setLinks((l) => [...l, { label: "", url: "" }])} className="btn-outline btn-sm mt-3">+ Add link</button>
      )}
    </div>
  );
}
