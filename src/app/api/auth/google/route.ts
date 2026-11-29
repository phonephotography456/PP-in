import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const LOGIN: Record<string, string> = { photographer: "/photographer/login", customer: "/reviewer/login" };

/**
 * Starts "Continue with Google" for the user or photographer portal. The PKCE verifier is stored in a cookie by the
 * server client; Google returns to /auth/callback, which finishes the sign-in and enforces the portal's role.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const portal = url.searchParams.get("portal") === "photographer" ? "photographer" : "customer";
  const rawNext = url.searchParams.get("next") ?? "";
  const next = /^\/(?![/\\])/.test(rawNext) ? rawNext : "";

  const callback = new URL("/auth/callback", url.origin);
  callback.searchParams.set("portal", portal);
  if (next) callback.searchParams.set("next", next);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    console.error("[auth/google] could not start Google sign-in", { status: error?.status, code: error?.code, message: error?.message });
    const back = new URL(LOGIN[portal], url.origin);
    back.searchParams.set("error", "Google sign-in is not available right now. Please use email and password.");
    return NextResponse.redirect(back);
  }
  return NextResponse.redirect(data.url);
}
