import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { ROLE_HOME, roleOf, type Role } from "@/lib/auth";
import { claimPhotographerRole, ensurePhotographerProfile, hasCustomerActivity } from "@/lib/photographer-profile";
import { log } from "@/lib/log";

const LOGIN: Record<string, string> = { photographer: "/photographer/login", customer: "/reviewer/login" };
const NAME: Record<Role, string> = { photographer: "photographer", customer: "user", admin: "admin" };

const googleOnly = (u: User) => (u.identities ?? []).every((i) => i.provider === "google");
/** First Google sign-in of a brand-new account (no other login method, created moments ago). */
const isNewGoogleAccount = (u: User) => Date.now() - Date.parse(u.created_at) < 10 * 60_000 && googleOnly(u);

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
    log.error("[auth/callback] code exchange failed", error ?? undefined);
    return fail("Google sign-in failed. Please try again.");
  }

  let user = data.user;
  let role = roleOf(user);
  let profileReady = false;
  // New Google accounts start as "customer" (DB default). One created from the photographer page becomes a photographer.
  // So does an older Google-only account that was never used as a customer (no reviews): e.g. a photographer sign-up
  // whose first Google redirect never reached this route, who then tries again later.
  if (portal === "photographer" && role === "customer" && googleOnly(user) && (isNewGoogleAccount(user) || !(await hasCustomerActivity(user.id)))) {
    // Profile insert does not depend on the role flip, so it overlaps with claim + token refresh.
    const [, refreshed] = await Promise.all([
      ensurePhotographerProfile(user),
      claimPhotographerRole(user.id).then(() => supabase.auth.refreshSession()), // new token carries the photographer role
    ]);
    profileReady = true;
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
    if (!profileReady) await ensurePhotographerProfile(user);
    return NextResponse.redirect(new URL(isNewGoogleAccount(user) ? "/photographer/setup" : ROLE_HOME.photographer, url.origin));
  }
  return NextResponse.redirect(new URL(next || ROLE_HOME.customer, url.origin));
}
