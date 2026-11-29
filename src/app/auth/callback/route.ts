import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { ROLE_HOME, roleOf, type Role } from "@/lib/auth";
import { claimPhotographerRole, ensurePhotographerProfile } from "@/lib/photographer-profile";

const LOGIN: Record<string, string> = { photographer: "/photographer/login", customer: "/reviewer/login" };
const NAME: Record<Role, string> = { photographer: "photographer", customer: "user", admin: "admin" };

/** First Google sign-in of a brand-new account (no other login method, created moments ago). */
const isNewGoogleAccount = (u: User) =>
  Date.now() - Date.parse(u.created_at) < 10 * 60_000 && (u.identities ?? []).every((i) => i.provider === "google");

// Google returns here (via Supabase) after "Continue with Google". Finishes the sign-in and keeps each portal to its role.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const portal: Role = url.searchParams.get("portal") === "photographer" ? "photographer" : "customer";
  const rawNext = url.searchParams.get("next") ?? "";
  const next = /^\/(?![/\\])/.test(rawNext) ? rawNext : "";
  const fail = (message: string) => {
    const back = new URL(LOGIN[portal], url.origin);
    back.searchParams.set("error", message);
    return NextResponse.redirect(back);
  };

  const code = url.searchParams.get("code");
  if (!code) return fail(url.searchParams.get("error") === "access_denied" ? "Google sign-in was cancelled." : "Google sign-in failed. Please try again.");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("[auth/callback] code exchange failed", { status: error?.status, code: error?.code, message: error?.message });
    return fail("Google sign-in failed. Please try again.");
  }

  let user = data.user;
  let role = roleOf(user);
  // New Google accounts start as "customer" (DB default). One created from the photographer page becomes a photographer.
  if (portal === "photographer" && role === "customer" && isNewGoogleAccount(user)) {
    await claimPhotographerRole(user.id);
    const refreshed = await supabase.auth.refreshSession(); // new token carries the photographer role
    if (refreshed.data.user) user = refreshed.data.user;
    role = roleOf(user);
  }

  if (role !== portal) {
    await supabase.auth.signOut({ scope: "local" });
    const other = role === "photographer" || role === "customer" ? NAME[role] : null;
    return fail(other
      ? `This Google account is registered as a ${other}. Please use the ${other} login.`
      : `We don't see a ${NAME[portal]} account for this Google account.`);
  }

  if (role === "photographer") {
    await ensurePhotographerProfile(user);
    return NextResponse.redirect(new URL(isNewGoogleAccount(user) ? "/photographer/profile" : ROLE_HOME.photographer, url.origin));
  }
  return NextResponse.redirect(new URL(next || ROLE_HOME.customer, url.origin));
}
