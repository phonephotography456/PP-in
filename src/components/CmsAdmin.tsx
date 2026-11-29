import Link from "next/link";
import { Field } from "./PanelUI";

type Seo = { seoTitle: string | null; metaDescription: string | null; isIndexable: boolean; status: "draft" | "published" };

/** SEO + publishing fields shared by the blog post and landing page forms. */
export function SeoAndStatusFields({ v, indexHint }: { v?: Seo; indexHint: string }) {
  return (
    <fieldset className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
      <legend className="sr-only">SEO and publishing</legend>
      <Field label="SEO title (optional)"><input name="seoTitle" maxLength={200} defaultValue={v?.seoTitle ?? ""} className="input" placeholder="Defaults to the title" /></Field>
      <Field label="Status">
        <select name="status" defaultValue={v?.status ?? "draft"} className="input">
          <option value="draft">Draft (only admins can see it)</option>
          <option value="published">Published</option>
        </select>
      </Field>
      <Field label="Meta description (optional)" className="md:col-span-2">
        <textarea name="metaDescription" maxLength={300} defaultValue={v?.metaDescription ?? ""} className="input min-h-16" placeholder="About 150 characters shown in search results" />
      </Field>
      <label className="flex items-start gap-2 text-sm md:col-span-2">
        <input type="checkbox" name="isIndexable" defaultChecked={v?.isIndexable ?? true} className="mt-1 accent-brand" />
        <span>Allow search engines to index this page <span className="block text-xs text-muted">{indexHint}</span></span>
      </label>
    </fieldset>
  );
}

/** Back link + preview link row above an edit form. */
export function EditorNav({ back, backLabel, preview, live }: { back: string; backLabel: string; preview?: string; live?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
      <Link href={back} className="font-semibold underline">← {backLabel}</Link>
      {/* Published: Preview opens the real public page. Draft: the admin-only preview. */}
      {(live ?? preview) && <Link href={(live ?? preview)!} target="_blank" className="btn-outline btn-sm">Preview</Link>}
    </div>
  );
}
