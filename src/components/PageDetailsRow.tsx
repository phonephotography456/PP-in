"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { savePageDetails } from "@/app/admin/actions";
import type { PageEdits } from "@/lib/page-seo";
import { AdminForm, AdminImageField } from "./AdminForm";
import { Field } from "./PanelUI";

const FIELDS = [["h1", "H1 heading", 200], ["text", "Text under H1", 300], ["title", "Title", 200], ["description", "Meta description", 300]] as const;

/** What the live page shows right now. `data-under-h1` marks the line under the heading on the public pages. */
async function readPage(path: string): Promise<Required<Omit<PageEdits, "banner">>> {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  const text = (selector: string) => doc.querySelector(selector)?.textContent?.trim() ?? "";
  return { h1: text("h1"), text: text("[data-under-h1]"), title: text("title"), description: doc.querySelector('meta[name="description"]')?.getAttribute("content") ?? "" };
}

export function PageDetailsRow({ path, label, edits, written, hasFaqs }: { path: string; label: string; edits?: PageEdits; /** Has written content; undefined = the page takes none. */ written?: boolean; /** Has FAQs; undefined = the page takes none. */ hasFaqs?: boolean }) {
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<Awaited<ReturnType<typeof readPage>> | "failed">();
  const saved = JSON.stringify(edits ?? {});
  const edited = !!edits && Object.values(edits).some(Boolean);

  // Read the page when the row is opened, and again after a save changed it.
  useEffect(() => {
    if (!open) return;
    let current = true;
    readPage(path).then((v) => current && setLive(v), () => current && setLive("failed"));
    return () => { current = false; };
  }, [open, path, saved]);

  return (
    <li className="card p-4">
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{label}</span>
          <span className="break-all text-sm text-muted">{path}</span>
          <span className="ml-auto text-sm font-semibold underline">{edited ? "Edit (changed)" : "Edit"}</span>
        </summary>
        {!live ? <p className="mt-4 text-sm text-muted">Loading current text…</p> : (
          <AdminForm action={savePageDetails} submit="Save" className="mt-4 grid gap-4" keepValues>
            <input type="hidden" name="path" value={path} />
            {live === "failed" && <p className="text-sm text-muted">The current text could not be loaded. Empty boxes keep the default.</p>}
            <Field label="Banner image (behind the H1; empty = the page's default)"><AdminImageField name="banner" defaultUrl={edits?.banner || undefined} optional /></Field>
            {FIELDS.map(([name, title, max]) => {
              const now = live === "failed" ? "" : live[name];
              const value = edits?.[name] || now;
              return (
                <Field key={name} label={title}>
                  {/* A box left as the page already shows it is not stored, so it keeps following the default. */}
                  {!edits?.[name] && <input type="hidden" name={`default_${name}`} value={now} />}
                  {max > 200
                    ? <textarea name={name} maxLength={max} defaultValue={value} className="input min-h-16" />
                    : <input name={name} maxLength={max} defaultValue={value} className="input" />}
                </Field>
              );
            })}
            <p className="text-sm text-muted">Empty a box and save to return to the default.</p>
            <Link href={path} target="_blank" className="text-sm font-semibold underline">View page</Link>
          </AdminForm>
        )}
      </details>
      {written !== undefined && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/admin/page-details/content?path=${encodeURIComponent(path)}`} className="btn-outline btn-sm inline-block">{written ? "Edit content" : "Write content"}</Link>
          <Link href={`/admin/page-details/faq?path=${encodeURIComponent(path)}`} className="btn-outline btn-sm inline-block">{hasFaqs ? "Edit FAQs" : "Add FAQs"}</Link>
        </div>
      )}
    </li>
  );
}
