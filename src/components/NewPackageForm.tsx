"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FieldError, PanelForm } from "./PanelForm";
import { RequiredMark } from "./PanelUI";
import { IMAGE_MAX_BYTES, IMAGE_TYPES, postImage } from "./ImageUpload";
import type { Result } from "@/app/photographer/(panel)/actions";

type Action = (prev: Result, fd: FormData) => Promise<Result>;

/**
 * Create-package form with a required banner image. The image needs the new package's id, so it is uploaded right
 * after the package is created. The file input has no `name`, so the file is never sent through the server action.
 */
/** copy: the server already copied the source banner, so a new image is optional and replaces that copy. current: that copied banner, shown until a new file is picked. */
export function NewPackageForm({ action, children, submit = "Create package", copy = false, current }: { action: Action; children: ReactNode; submit?: string; copy?: boolean; current?: ReactNode }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pick(f: File | undefined) {
    if (f && (!IMAGE_TYPES.includes(f.type) || f.size > IMAGE_MAX_BYTES)) { setError(`${f.name}: use a JPEG, PNG or WebP up to 5 MB.`); setFile(null); return; }
    setError(null);
    setFile(f ?? null);
  }

  // The banner is uploaded inside the action, not in onSuccess: saving revalidates the page, which swaps this form for
  // the new package card in the same render, so an effect-based upload would never run.
  const create = useCallback(async (prev: Result, fd: FormData): Promise<Result> => {
    const r = await action(prev, fd);
    if (r?.ok && r.id && file) {
      const res = await postImage("package", r.id, file, copy);
      router.refresh();
      if (!res.ok) return { error: `Package saved, but the banner failed. Open Edit to change it. ${res.text}` };
    }
    return r;
  }, [action, file, router, copy]);

  const onSuccess = useCallback(() => {
    document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
    router.refresh();
  }, [router]);

  return (
    <PanelForm action={create} submit={submit} className="grid gap-3" onSuccess={onSuccess}>
      {/* Banner first, the details below it, the submit button last. */}
      <div>
        <p className="label">{copy ? "Banner image (copied, you can replace it)" : <>Banner image<RequiredMark /></>}</p>
        {preview ? (
          <div className="mb-2 aspect-[16/9] w-full max-w-xs overflow-hidden border border-line bg-surface">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Banner preview" className="h-full w-full object-cover" />
          </div>
        ) : current && <div className="mb-2">{current}</div>}
        <label className="btn-outline relative inline-block cursor-pointer text-xs">
          {file ? "Change image" : copy ? "Choose a different banner" : "Upload banner image"}
          {/* sr-only (not display:none) so the browser can still flag it as required. */}
          <input type="file" required={!copy} data-field="banner" accept={IMAGE_TYPES.join(",")} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <FieldError name="banner" />
        {error && <p role="alert" className="mt-1 text-xs font-semibold text-danger-strong">{error}</p>}
      </div>
      {children}
    </PanelForm>
  );
}
