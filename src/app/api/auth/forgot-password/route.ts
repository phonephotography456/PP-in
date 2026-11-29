import { createClient } from "@/lib/supabase/server";
import { emailFailed, findAccount, sentInfo } from "@/lib/auth-email";
import { limited } from "@/lib/rate-limit";
import { body, email, fail } from "@/lib/validate";

export async function POST(req: Request) {
  const addr = email((await body(req)).email);
  if (!addr) return fail("Enter a valid email address.");

  const rl = await limited(req, "forgot", addr);
  if (rl) return rl;

  if (!(await findAccount(addr))) return fail("No account found with this email. Check it or create an account.", 404);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(addr);
  if (error) return emailFailed("forgot-password", error);
  return Response.json({ ok: true, message: `We sent a password reset code to ${addr}.`, ...sentInfo() });
}
