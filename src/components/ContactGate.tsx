"use client";
import { useEffect, useRef, useState } from "react";
import { SITE_NAME } from "@/lib/site";

/**
 * Every Call / WhatsApp button of a photographer opens this notice first. It offers both contact options (each only when
 * the photographer has it); the visitor then calls or opens WhatsApp from the notice. `tel` / `wa` are ready-made
 * tel: and wa.me links (lib/format.ts). The dialog is only mounted while open, so a page of cards carries one at most.
 */
export function ContactButton({ tel, wa, label, className, lead }: { tel: string | null; wa: string | null; label: string; className: string; lead: Lead }) {
  const [open, setOpen] = useState(false);
  if (!tel && !wa) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && <ContactNotice tel={tel} wa={wa} lead={lead} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Whose contact this is: photographer slug, plus the package for buttons on a package card (none: profile / listing). */
export type Lead = { slug: string; packageId?: string };

/** Counts the lead in the background (sendBeacon survives the jump to the dialer / WhatsApp). Never blocks the contact. */
function recordLead(lead: Lead, channel: "call" | "whatsapp") {
  try {
    navigator.sendBeacon?.("/api/contact-lead", new Blob([JSON.stringify({ ...lead, channel })], { type: "application/json" }));
  } catch {
    // tracking must never stop the visitor from calling
  }
}

function ContactNotice({ tel, wa, lead, onClose }: { tel: string | null; wa: string | null; lead: Lead; onClose: () => void }) {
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
        {tel && (
          <a href={tel} className="btn-primary" onClick={() => { recordLead(lead, "call"); ref.current?.close(); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
            Call now
          </a>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-outline text-green-700" onClick={() => { recordLead(lead, "whatsapp"); ref.current?.close(); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#25D366" aria-hidden><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.5h-.01a9.4 9.4 0 0 1-4.8-1.31l-.34-.2-3.57.94.95-3.48-.22-.36a9.43 9.43 0 0 1-1.44-5.02c0-5.2 4.24-9.44 9.45-9.44 2.52 0 4.89.98 6.68 2.77a9.38 9.38 0 0 1 2.76 6.68c0 5.21-4.24 9.44-9.45 9.44zm8.04-17.48A11.3 11.3 0 0 0 12.05.7C5.78.7.68 5.8.68 12.06c0 2 .52 3.96 1.52 5.68L.58 23.3l5.7-1.5a11.33 11.33 0 0 0 5.76 1.47h.01c6.27 0 11.37-5.1 11.37-11.36 0-3.04-1.18-5.89-3.33-8.04z" /></svg>
            WhatsApp now
          </a>
        )}
      </div>
    </dialog>
  );
}
