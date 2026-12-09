import { createClient } from "@/lib/supabase/server";
import { emailFailed, findAccount, sentInfo } from "@/lib/auth-email";
import { limited } from "@/lib/rate-limit";
import { body, email, fail, passwordOk, phone10, str } from "@/lib/validate";
import { guarded } from "@/lib/unavailable";

const LABEL: Record<string, string> = { photographer: "a photographer", customer: "a customer", admin: "an admin" };

// Public registration. role: "photographer" | "customer" only; anything else is a customer.
// The role is stamped into app_metadata by the assign_default_role DB trigger.
export const POST = guarded(async (req) => {
  const b = await body(req);
  const addr = email(b.email);
  const photographer = b.role === "photographer";
  const name = str(b.name, 150);
  if (!addr) return fail("Enter a valid email address.");
  if (!passwordOk(b.password)) return fail("Password must be 8-72 characters.");
  if (!name) return fail(photographer ? "Business name is required." : "Name is required.");
  const phone = photographer && str(b.phone, 20) ? phone10(b.phone) : "";
  if (photographer && str(b.phone, 20) && !phone) return fail("Phone must be a 10-digit mobile number.");

  const rl = await limited(req, "register", addr);
  if (rl) return rl;

  const supabase = await createClient();
  const existing = await findAccount(addr);
  if (existing?.confirmed) {
    const wanted = photographer ? "photographer" : "customer";
    const msg = existing.role && existing.role !== wanted
      ? `This email is already registered as ${LABEL[existing.role] ?? "another account"}. Use a different email.`
      : "An account with this email already exists. Please log in instead.";
    return fail(msg, 409);
  }
  if (existing) {
    // Registered but never verified: send a fresh code instead of creating a second account.
    const { error } = await supabase.auth.resend({ type: "signup", email: addr });
    if (error) return emailFailed("register", error);
    return Response.json({ ok: true, message: `This email is not verified yet. We sent a new code to ${addr}.`, ...sentInfo() });
  }

  const { error } = await supabase.auth.signUp({
    email: addr,
    password: b.password,
    options: {
      data: photographer
        ? { signup_role: "photographer", business_name: name, phone }
        : { full_name: name },
    },
  });
  if (error) return emailFailed("register", error);
  return Response.json({ ok: true, message: `We sent a 6-digit code to ${addr}.`, ...sentInfo() });
});
