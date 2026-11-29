import { roleOf } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { body, fail, str } from "@/lib/validate";

/** Saves "What should we call you?" for a signed-in user (first Google sign-up). Stored on the account's profile data. */
export async function POST(req: Request) {
  const name = str((await body(req)).name, 60).replace(/\s+/g, " ");
  if (name.length < 2) return fail("Enter at least 2 characters.");

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || roleOf(data.user) !== "customer") return fail("Please log in again.", 401);

  const { error } = await supabase.auth.updateUser({ data: { full_name: name, name_confirmed: true } });
  if (error) {
    console.error("[auth/name] update failed", { status: error.status, code: error.code, message: error.message });
    return fail("Could not save your name. Please try again.", 502);
  }
  return Response.json({ ok: true, name });
}
