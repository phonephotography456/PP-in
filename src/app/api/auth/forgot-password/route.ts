import { createClient } from "@/lib/supabase/server";
import { emailFailed, findAccount, sentInfo, wrongPortal } from "@/lib/auth-email";
import { limited } from "@/lib/rate-limit";
import { body, email, fail } from "@/lib/validate";
import { guarded } from "@/lib/unavailable";

export const POST = guarded(async (req) => {
  const b = await body(req);
  const addr = email(b.email);
  if (!addr) return fail("Enter a valid email address.");

  const rl = await limited(req, "forgot", addr);
  if (rl) return rl;

  // Only email a reset code to an account of this portal (user or photographer).
  const blocked = wrongPortal(await findAccount(addr), b.portal);
  if (blocked) return blocked;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(addr);
  if (error) return emailFailed("forgot-password", error);
  return Response.json({ ok: true, message: `We sent a password reset code to ${addr}.`, ...sentInfo() });
});
