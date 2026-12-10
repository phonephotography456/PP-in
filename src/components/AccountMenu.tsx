"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

export type Account = { name: string; role: "customer" | "photographer" | "admin" | null; home: string; avatar: string | null; needsName: boolean };

// One /api/auth/me request per page load, shared by the desktop menu and the mobile menu.
let pending: Promise<Account | null> | null = null;
const loadAccount = () =>
  (pending ??= fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).then((j) => j.account ?? null).catch(() => null));

/** Signed-in account, or null while loading / signed out. */
export function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  useEffect(() => {
    let live = true;
    loadAccount().then((a) => live && setAccount(a));
    return () => { live = false; };
  }, []);
  return [account, setAccount] as const;
}

export async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
  // Full reload on purpose: clears the cached account and every signed-in view, not just the current route.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/";
}

export function Avatar({ account, size = 32 }: { account: Account; size?: number }) {
  return account.avatar ? (
    // eslint-disable-next-line @next/next/no-img-element -- Google profile photo, not one of our images
    <img src={account.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-ink text-sm font-bold text-on-brand" style={{ width: size, height: size }}>
      {account.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Header right side: `children` (Become a Photographer + Login) for visitors, avatar + name menu once signed in. */
export function AccountMenu({ children }: { children: ReactNode }) {
  const [account, setAccount] = useAccount();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!account) return <>{children}</>;
  const item = "block w-full px-4 py-2.5 text-left text-sm font-medium hover:bg-surface";
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-full border border-line bg-canvas py-1 pl-1 pr-3 text-sm font-semibold hover:border-ink">
        <Avatar account={account} />
        <span className="max-w-[140px] truncate">{account.name}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={`transition ${open ? "rotate-180" : ""}`} aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div role="menu" className="menu-panel absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden">
          <p className="truncate border-b border-line px-4 py-3 text-xs text-muted">Signed in as <span className="font-semibold text-ink">{account.name}</span></p>
          {account.role === "customer"
            ? <Link role="menuitem" href="/reviewer/reviews" onClick={() => setOpen(false)} className={item}>My reviews</Link>
            : <Link role="menuitem" href={account.home} onClick={() => setOpen(false)} className={item}>Dashboard</Link>}
          <button role="menuitem" type="button" onClick={signOut} className={`${item} border-t border-line`}>Sign out</button>
        </div>
      )}
      {account.needsName && <NamePrompt account={account} onSaved={(name) => setAccount({ ...account, name, needsName: false })} />}
    </div>
  );
}

/** First Google sign-up: "What should we call you?" Must be answered once; saved to the account. */
function NamePrompt({ account, onSaved }: { account: Account; onSaved: (name: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const name = String(new FormData(e.currentTarget).get("name") ?? "");
    const res = await fetch("/api/auth/name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(json.error ?? "Network error. Please try again.");
    ref.current?.close();
    onSaved(json.name);
  }

  return (
    <dialog ref={ref} aria-label="What should we call you?" onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(440px,calc(100vw-2rem))] border border-ink bg-canvas p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <form onSubmit={submit} className="p-6 sm:p-8">
        <Avatar account={account} size={48} />
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight">Welcome! What should we call you?</h2>
        <p className="mt-1 text-sm text-muted">This name appears on the reviews you write.</p>
        <label htmlFor="welcome-name" className="label mt-6">Your name</label>
        <input id="welcome-name" name="name" required minLength={2} maxLength={60} autoFocus autoComplete="name" defaultValue={account.name} className="input px-4 py-3" />
        {error && <p role="alert" className="mt-2 text-sm font-medium text-danger-strong">{error}</p>}
        <button disabled={busy} className="btn-primary mt-5 w-full py-3 text-base disabled:opacity-60">{busy ? "Saving…" : "Continue"}</button>
      </form>
    </dialog>
  );
}
