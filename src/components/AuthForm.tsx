"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthLayout } from "./AuthLayout";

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
  const [error, setError] = useState("");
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
    const res = await fetch(`/api/auth/${c.endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, portal, role: portal === "photographer" ? "photographer" : "customer" }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error ?? "Something went wrong.");
    const email = encodeURIComponent(String(data.email ?? ""));
    if (mode === "login" || mode === "verify") return router.replace(next || (json.redirect ?? "/"));
    if (mode === "register") return router.push(`${base}/verify?email=${email}${q}`);
    if (mode === "forgot") return router.push(`${base}/reset-password?email=${email}`);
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
      <form method="post" onSubmit={onSubmit} className="space-y-5">
        {mode === "register" && (
          <div>
            <label htmlFor="auth-name" className={label}>{portal === "photographer" ? "Business name" : "Full name"}</label>
            <input id="auth-name" name="name" required maxLength={150} className={input} autoComplete={portal === "photographer" ? "organization" : "name"}
              placeholder={portal === "photographer" ? "e.g. Mumbai Moments" : "e.g. Priya Sharma"} />
          </div>
        )}
        {mode === "register" && portal === "photographer" && (
          <div>
            <label htmlFor="auth-phone" className={label}>Phone <span className="font-normal opacity-60">(optional)</span></label>
            <input id="auth-phone" name="phone" type="tel" maxLength={20} className={input} autoComplete="tel" placeholder="+91 98765 43210" />
          </div>
        )}
        <div>
          <label htmlFor="auth-email" className={label}>Email</label>
          <input id="auth-email" name="email" type="email" required className={input} placeholder="you@example.com"
            defaultValue={params.get("email") ?? ""} autoComplete="email" />
        </div>
        {needsCode && (
          <div>
            <label htmlFor="auth-code" className={label}>6-digit code</label>
            <input id="auth-code" name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="••••••"
              className={`${input} text-center text-lg font-bold tracking-[0.5em]`} autoComplete="one-time-code" />
          </div>
        )}
        {needsPassword && (
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="auth-password" className={label}>{mode === "reset" ? "New password" : "Password"}</label>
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
