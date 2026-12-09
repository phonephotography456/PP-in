import { createClient } from "@/lib/supabase/server";
import { emailFailed, findAccount, sentInfo, wrongPortal } from "@/lib/auth-email";
import { limited } from "@/lib/rate-limit";
import { body, email, fail } from "@/lib/validate";
import { guarded } from "@/lib/unavailable";

// Sends the verification code (type "signup") or password reset code (type "recovery") again.
export const POST = guarded(async (req) => {
  const b = await body(req);
  const addr = email(b.email);
  const type = b.type === "recovery" ? "recovery" : "signup";
  if (!addr) return fail("Enter a valid email address.");

  const rl = await limited(req, "resend", addr);
  if (rl) return rl;

  const account = await findAccount(addr);
  const blocked = wrongPortal(account, b.portal);
  if (blocked || !account) return blocked ?? fail("No account found with this email.", 404);
  if (type === "signup" && account.confirmed) return fail("This email is already verified. Please log in.", 409);

  const supabase = await createClient();
  const { error } = type === "signup"
    ? await supabase.auth.resend({ type: "signup", email: addr })
    : await supabase.auth.resetPasswordForEmail(addr);
  if (error) return emailFailed("resend", error);
  return Response.json({ ok: true, message: `New code sent to ${addr}.`, ...sentInfo() });
});
