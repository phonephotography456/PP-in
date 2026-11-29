"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthLayout } from "./AuthLayout";
import { RequiredMark } from "./PanelUI";
import { PHONE_INPUT } from "@/lib/validate";

export type Portal = "photographer" | "customer" | "admin";
type Mode = "login" | "register" | "verify" | "forgot" | "reset";

const BASE: Record<Portal, string> = { photographer: "/photographer", customer: "/reviewer", admin: "" };

const COPY: Record<Mode, { title: string; subtitle: string; submit: string; endpoint: string }> = {
  login: { title: "Welcome back", subtitle: "Log in to rate and review the photographers you booked.", submit: "Log in", endpoint: "login" },
  register: { title: "Create your account", subtitle: "Join to share your experience and help others choose.", submit: "Create account", endpoint: "register" },
  verify: { title: "Check your inbox", subtitle: "Enter the 6-digit code we sent to your email.", submit: "Verify email", endpoint: "verify" },
  forgot: { title: "Forgot your password?", subtitle: "Enter your email and we will send you a reset code.", submit: "Send reset code", endpoint: "forgot-password" },
  reset: { title: "Set a new password", subtitle: "Enter the code from your email and choose a new password.", submit: "Set new password", endpoint: "reset-password" },
};

// Portal-specific headings; anything not listed falls back to COPY.
const PORTAL_COPY: Partial<Record<Portal, Partial<Record<Mode, { title: string; subtitle: string }>>>> = {
  photographer: {
    login: { title: "Welcome back", subtitle: "Log in to manage your packages, portfolio and enquiries." },
    register: { title: "Start earning", subtitle: "Create your free photographer profile in a minute." },
  },
  admin: { login: { title: "Admin log in", subtitle: "Restricted area. Authorised staff only." } },
};

// Auth form shared by every portal, framed by a portal-specific layout. Posts JSON to /api/auth/*.
export function AuthForm({ mode, portal }: { mode: Mode; portal: Portal }) {
  const router = useRouter();
  const params = useSearchParams();
  // A failed Google sign-in comes back with ?error=<message> (set by /auth/callback); shown as plain text.
  const [error, setError] = useState(() => params.get("error")?.slice(0, 200) ?? "");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const base = BASE[portal];
  // Customers sent here from a service page return to it afterwards. Same-site paths only.
  const rawNext = params.get("next") ?? "";
  const next = portal === "customer" && /^\/(?![/\\])/.test(rawNext) ? rawNext : "";
  const q = next ? `&next=${encodeURIComponent(next)}` : "";
  const c = COPY[mode];
  const needsCode = mode === "verify" || mode === "reset";
  const needsPassword = mode === "login" || mode === "register" || mode === "reset";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const { res, json } = await postJson(c.endpoint, { ...data, portal, role: portal === "photographer" ? "photographer" : "customer" });
    setBusy(false);
    const email = encodeURIComponent(String(data.email ?? ""));
    // Unverified account trying to log in: straight to the code screen, where a new code can be requested.
    if (res?.status === 403 && json.unverified) return router.push(`${base}/verify?email=${email}${q}`);
    if (!res?.ok) return setError(json.error ?? "Network error. Check your connection and try again.");
    if (mode === "login" || mode === "verify") return router.replace(next || (json.redirect ?? "/"));
    if (mode === "register") return router.push(`${base}/verify?email=${email}${timing(json)}${q}`);
    if (mode === "forgot") return router.push(`${base}/reset-password?email=${email}${timing(json)}`);
    router.push(`${base}/login`);
  }

  const dark = portal === "photographer";
  const heading = PORTAL_COPY[portal]?.[mode] ?? c;
  const input = dark
    ? "w-full rounded-xl border border-on-brand/15 bg-on-brand/5 px-4 py-3 text-sm text-on-brand outline-none transition placeholder:text-on-brand/35 focus:border-on-brand focus:ring-2 focus:ring-on-brand/15"
    : "input px-4 py-3";
  const label = `mb-1.5 block text-xs font-semibold ${dark ? "text-on-brand/80" : "text-ink"}`;
  const link = `font-semibold underline underline-offset-4 ${dark ? "text-on-brand" : "text-ink"}`;
  const loginHref = `${base}/login${q.replace("&", "?")}`;

  return (
    <AuthLayout portal={portal} title={heading.title} subtitle={heading.subtitle}>
      {(mode === "login" || mode === "register") && portal !== "admin" && (
        <>
          {/* Plain link: the server starts the Google flow and keeps the PKCE verifier in a cookie. */}
          <a href={`/api/auth/google?portal=${portal}${q}`}
            className={`btn w-full gap-3 border py-3.5 text-base ${dark ? "border-on-brand/20 bg-on-brand/5 text-on-brand hover:bg-on-brand/10" : "border-line bg-canvas text-ink hover:border-ink"}`}>
            <GoogleIcon />
            {mode === "register" ? "Sign up with Google" : "Continue with Google"}
          </a>
          <div className={`my-6 flex items-center gap-4 text-xs font-medium uppercase tracking-wider ${dark ? "text-on-brand/40" : "text-muted"}`}>
            <span className={`h-px flex-1 ${dark ? "bg-on-brand/15" : "bg-line"}`} />
            or with email
            <span className={`h-px flex-1 ${dark ? "bg-on-brand/15" : "bg-line"}`} />
          </div>
        </>
      )}
      <form method="post" onSubmit={onSubmit} className="space-y-5">
        {mode === "register" && (
          <div>
            <label htmlFor="auth-name" className={label}>{portal === "photographer" ? "Business name" : "Full name"}<RequiredMark /></label>
            <input id="auth-name" name="name" required maxLength={150} className={input} autoComplete={portal === "photographer" ? "organization" : "name"}
              placeholder={portal === "photographer" ? "e.g. Mumbai Moments" : "e.g. Priya Sharma"} />
          </div>
        )}
        {mode === "register" && portal === "photographer" && (
          <div>
            <label htmlFor="auth-phone" className={label}>Phone <span className="font-normal opacity-60">(optional)</span></label>
            <input id="auth-phone" name="phone" {...PHONE_INPUT} className={input} autoComplete="tel-national" />
          </div>
        )}
        <div>
          <label htmlFor="auth-email" className={label}>Email<RequiredMark /></label>
          <input id="auth-email" name="email" type="email" required className={input} placeholder="you@example.com"
            defaultValue={params.get("email") ?? ""} autoComplete="email" />
        </div>
        {needsCode && <OtpStatus email={params.get("email") ?? ""} type={mode === "reset" ? "recovery" : "signup"} portal={portal} dark={dark} />}
        {needsCode && (
          <div>
            <label htmlFor="auth-code" className={label}>6-digit code<RequiredMark /></label>
            <input id="auth-code" name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="••••••"
              className={`${input} text-center text-lg font-bold tracking-[0.5em]`} autoComplete="one-time-code" />
          </div>
        )}
        {needsPassword && (
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="auth-password" className={label}>{mode === "reset" ? "New password" : "Password"}<RequiredMark /></label>
              {mode === "login" && portal !== "admin" && (
                <Link href={`${base}/forgot-password`} className={`text-xs ${dark ? "text-on-brand/60 hover:text-on-brand" : "text-muted hover:text-ink"}`}>Forgot password?</Link>
              )}
            </div>
            <div className="relative">
              <input id="auth-password" name="password" type={showPassword ? "text" : "password"} required minLength={8} maxLength={72}
                className={`${input} pr-16`} placeholder="Minimum 8 characters"
                autoComplete={mode === "login" ? "current-password" : "new-password"} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword}
                className={`absolute inset-y-0 right-0 px-4 text-xs font-semibold ${dark ? "text-on-brand/60 hover:text-on-brand" : "text-muted hover:text-ink"}`}>
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className={`rounded-xl border px-4 py-3 text-sm font-medium ${dark ? "border-on-brand/20 bg-on-brand/10 text-on-brand" : "border-danger/20 bg-danger-soft text-danger"}`}>{error}</p>
        )}
        <button disabled={busy} className={`btn w-full py-3.5 text-base disabled:opacity-60 ${dark ? "bg-canvas text-ink hover:bg-surface" : "bg-brand text-on-brand hover:bg-brand-dark"}`}>
          {busy ? "Please wait…" : c.submit}
        </button>
      </form>

      <p className={`mt-8 text-center text-sm ${dark ? "text-on-brand/60" : "text-muted"}`}>
        {mode === "login" && portal !== "admin" && (
          <>{dark ? "New to PhonePhotography?" : "Don't have an account?"}{" "}
            <Link href={`${base}/register${q.replace("&", "?")}`} className={link}>{dark ? "Become a photographer" : "Create account"}</Link></>
        )}
        {mode === "register" && <>Already have an account? <Link href={loginHref} className={link}>Log in</Link></>}
        {mode !== "login" && mode !== "register" && <Link href={loginHref} className={link}>Back to log in</Link>}
      </p>
    </AuthLayout>
  );
}

type Json = { error?: string; unverified?: boolean; redirect?: string; sentAt?: number; expiresIn?: number; resendIn?: number };

async function postJson(endpoint: string, payload: unknown): Promise<{ res: Response | null; json: Json }> {
  try {
    const res = await fetch(`/api/auth/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    return { res, json: await res.json().catch(() => ({})) };
  } catch {
    return { res: null, json: {} };
  }
}

/** Code timing carried to the verify / reset screen in the URL, so the countdown survives the navigation. */
const timing = (j: Json) => (j.sentAt ? `&sent=${j.sentAt}&ttl=${j.expiresIn ?? 600}&cd=${j.resendIn ?? 60}` : "");

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** "Code sent to …", a live expiry countdown and a Resend button with a cooldown. */
function OtpStatus({ email, type, portal, dark }: { email: string; type: "signup" | "recovery"; portal: Portal; dark: boolean }) {
  const params = useSearchParams();
  const [sent, setSent] = useState(() => {
    const at = Number(params.get("sent"));
    return at ? { at, ttl: Number(params.get("ttl")) || 600, cd: Number(params.get("cd")) || 60, again: false } : null;
  });
  // Clock starts after mount: reading Date.now() during render would differ between server and browser (hydration).
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);

  const elapsed = sent && now ? Math.max(0, Math.floor((now - sent.at) / 1000)) : 0;
  const left = sent ? Math.max(0, sent.ttl - elapsed) : 0;
  const wait = sent ? Math.max(0, sent.cd - elapsed) : 0;

  async function resend() {
    setError("");
    setBusy(true);
    const { res, json } = await postJson("resend", { email, type, portal });
    setBusy(false);
    if (!res?.ok || !json.sentAt) return setError(json.error ?? "Network error. Check your connection and try again.");
    setSent({ at: json.sentAt, ttl: json.expiresIn ?? 600, cd: json.resendIn ?? 60, again: true });
    setNow(Date.now());
  }

  const box = dark ? "border-on-brand/15 bg-on-brand/5" : "border-line bg-surface";
  const muted = dark ? "text-on-brand/60" : "text-muted";
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${box}`} aria-live="polite">
      {sent ? (
        <>
          <p className="font-semibold">{sent.again ? "New code sent" : "Code sent"} to <span className="break-words">{email || "your email"}</span></p>
          <p className={`mt-0.5 ${muted}`}>
            {left > 0
              ? <>Code expires in <span className="font-semibold tabular-nums">{clock(left)}</span>. Check spam if you do not see it.</>
              : "This code has expired. Send a new one."}
          </p>
        </>
      ) : (
        <p className={muted}>Enter the code we emailed to <span className="break-words font-semibold">{email || "you"}</span>. Did not get it? Send a new one.</p>
      )}
      {error && <p role="alert" className={`mt-2 font-medium ${dark ? "text-on-brand" : "text-danger-strong"}`}>{error}</p>}
      <button type="button" onClick={resend} disabled={busy || wait > 0 || !email}
        className={`mt-2 text-sm font-semibold underline underline-offset-4 disabled:no-underline disabled:opacity-50 ${dark ? "text-on-brand" : "text-ink"}`}>
        {busy ? "Sending…" : wait > 0 ? `Resend code in ${clock(wait)}` : "Resend code"}
      </button>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden className="shrink-0 rounded-full bg-white p-0.5">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
