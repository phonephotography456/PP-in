"use client";
import { useState } from "react";

/**
 * Share the current page. Phones open the system share sheet (WhatsApp, Instagram, SMS…); browsers without it get
 * WhatsApp and Copy link. The page's og:image (app/og/p/[slug]) is what the shared preview shows.
 */
export function ShareButton({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
      } catch {
        // cancelled by the visitor
      }
      return;
    }
    setOpen((o) => !o);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the address bar still has the link
    }
  }

  return (
    <div className="relative">
      <button type="button" className="btn-outline" onClick={share} aria-expanded={open}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        Share
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 flex w-48 flex-col border border-line bg-canvas p-1 shadow-lg">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`${text} ${typeof window === "undefined" ? "" : window.location.href}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 text-sm font-semibold hover:bg-surface"
            onClick={() => setOpen(false)}
          >
            WhatsApp
          </a>
          <button type="button" className="px-3 py-2 text-left text-sm font-semibold hover:bg-surface" onClick={copy}>
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>
      )}
    </div>
  );
}
