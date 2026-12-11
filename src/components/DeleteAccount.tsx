"use client";
import { useActionState, useRef, useState } from "react";
import type { Result } from "@/app/admin/actions";

/** Same word the server action checks (app/admin/actions.ts). */
const WORD = "deleteuser";

/** "Delete account" button: a dialog explains what goes and enables the delete only once WORD is typed. */
export function DeleteAccount({ action, id, name }: { action: (prev: Result, fd: FormData) => Promise<Result>; id: string; name: string }) {
  const [result, formAction, pending] = useActionState(action, null);
  const [typed, setTyped] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => { ref.current?.close(); setTyped(""); };

  return (
    <>
      <button type="button" className="btn-outline btn-sm text-danger-strong" onClick={() => ref.current?.showModal()}>Delete account</button>
      <dialog
        ref={ref}
        aria-labelledby="delete-account-title"
        onClose={() => setTyped("")}
        className="m-auto w-[min(480px,calc(100vw-2rem))] border border-ink bg-canvas p-0 text-ink shadow-2xl backdrop:bg-black/60"
      >
        <form action={formAction} className="grid gap-4 p-5 sm:p-6">
          <h2 id="delete-account-title" className="text-lg font-bold">Delete {name} permanently?</h2>
          <p className="text-sm text-muted">
            This deletes the login, profile, packages, portfolio, reviews, contact leads and all uploaded images. It cannot be undone.
          </p>
          <input type="hidden" name="id" value={id} />
          <label className="grid gap-1 text-sm">
            <span>Type <strong className="font-mono">{WORD}</strong> to confirm</span>
            <input name="confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="input" />
          </label>
          {result?.error && <p role="alert" className="text-xs font-semibold text-danger-strong">{result.error}</p>}
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="btn-outline" onClick={close}>Cancel</button>
            <button type="submit" disabled={typed !== WORD || pending} className="btn-primary bg-danger-strong disabled:opacity-50">
              {pending ? "Deleting…" : "Delete permanently"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
