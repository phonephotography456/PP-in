"use client";
import { useEffect, useRef, useState } from "react";
import { SITE_NAME } from "@/lib/site";

/**
 * Every Call / WhatsApp button of a photographer opens this notice first. It offers both contact options (each only when
 * the photographer has it); the visitor then calls or opens WhatsApp from the notice. `tel` / `wa` are ready-made
 * tel: and wa.me links (lib/format.ts). The dialog is only mounted while open, so a page of cards carries one at most.
 */
export function ContactButton({ tel, wa, label, className }: { tel: string | null; wa: string | null; label: string; className: string }) {
  const [open, setOpen] = useState(false);
  if (!tel && !wa) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && <ContactNotice tel={tel} wa={wa} onClose={() => setOpen(false)} />}
    </>
  );
}

function ContactNotice({ tel, wa, onClose }: { tel: string | null; wa: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="contact-notice-title"
      onClose={onClose}
      // Clicking the dimmed backdrop (the dialog element itself, outside the panel) closes it.
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="m-auto w-[min(480px,calc(100vw-2rem))] border border-ink bg-canvas p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6">
        <h2 id="contact-notice-title" className="text-lg font-bold leading-tight">Before you contact this photographer</h2>
        <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center text-muted hover:text-ink">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <div className="px-5 pb-5 pt-2 sm:px-6">
        <p className="text-sm text-muted">
          From here on, your conversation, booking and payments are strictly between you and the photographer. {SITE_NAME} is not a party to it and takes no responsibility for it.
        </p>
        <p className="mt-4 border border-line bg-surface p-3 text-sm font-semibold">
          Please don&apos;t pay the full amount in advance. Pay only a small token advance and settle the rest after the service is delivered.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4 sm:px-6">
        <button type="button" className="btn-outline" onClick={() => ref.current?.close()}>Cancel</button>
        {tel && <a href={tel} className="btn-primary" onClick={() => ref.current?.close()}>Call now</a>}
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-outline" onClick={() => ref.current?.close()}>WhatsApp now</a>}
      </div>
    </dialog>
  );
}
