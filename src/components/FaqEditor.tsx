"use client";

import { useState } from "react";
import { savePageFaqs } from "@/app/admin/actions";
import { FAQ_A_MAX, FAQ_MAX, FAQ_Q_MAX, type PageFaq } from "@/lib/page-seo";
import { AdminForm } from "./AdminForm";
import { Field } from "./PanelUI";

/** Question / answer rows of one page. Every row is a pair of q / a fields; the action drops fully empty rows. */
export function FaqEditor({ path, initial }: { path: string; initial: PageFaq[] }) {
  // A stable id per row keeps typed text with its row when an earlier row is removed.
  const [rows, setRows] = useState(() => (initial.length ? initial : [{ q: "", a: "" }]).map((f, i) => ({ ...f, id: i })));
  const [next, setNext] = useState(rows.length);
  return (
    <AdminForm action={savePageFaqs} submit="Save FAQs" keepValues className="card grid gap-5 p-5 sm:p-6">
      <input type="hidden" name="path" value={path} />
      {rows.map((r, i) => (
        <fieldset key={r.id} className="grid gap-3 border border-line p-4">
          <legend className="px-1 text-sm font-semibold">FAQ {i + 1}</legend>
          <Field label="Question"><input name="q" maxLength={FAQ_Q_MAX} defaultValue={r.q} className="input" /></Field>
          <Field label="Answer"><textarea name="a" maxLength={FAQ_A_MAX} defaultValue={r.a} className="input min-h-24" /></Field>
          <button type="button" onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))} className="btn-outline btn-sm justify-self-start">Remove</button>
        </fieldset>
      ))}
      <div>
        <button type="button" disabled={rows.length >= FAQ_MAX} onClick={() => { setRows((all) => [...all, { id: next, q: "", a: "" }]); setNext(next + 1); }} className="btn-outline btn-sm disabled:opacity-60">Add FAQ</button>
      </div>
      <p className="text-sm text-muted">Shown below the written content, with FAQ markup for search engines. Remove every FAQ and save to take the section off the page.</p>
    </AdminForm>
  );
}
