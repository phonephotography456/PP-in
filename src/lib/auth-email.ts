import "server-only";
import { sql } from "drizzle-orm";
import type { AuthError } from "@supabase/supabase-js";
import { db } from "@/db";
import { fail } from "@/lib/validate";

/**
 * Code lifetime and resend cooldown shown to the user. Must match the Supabase Auth settings
 * (Dashboard → Authentication → Emails: "Email OTP Expiration" and the email rate limit; locally supabase/config.toml).
 */
export const OTP_EXPIRY_SECONDS = Number(process.env.AUTH_OTP_EXPIRY_SECONDS ?? 600);
export const RESEND_COOLDOWN_SECONDS = Number(process.env.AUTH_RESEND_COOLDOWN_SECONDS ?? 60);

/** Timing info the verify / reset screens use for the countdown and the resend button. */
export const sentInfo = () => ({ sentAt: Date.now(), expiresIn: OTP_EXPIRY_SECONDS, resendIn: RESEND_COOLDOWN_SECONDS });

/** Existing account for an email, or null. Reads auth.users through the server-only database connection. */
export async function findAccount(email: string) {
  const rows = await db.execute<{ confirmed: boolean; role: string | null }>(sql`
    select email_confirmed_at is not null as confirmed, raw_app_meta_data->>'role' as role
    from auth.users where lower(email) = ${email} and deleted_at is null limit 1`);
  return Array.from(rows)[0] ?? null;
}

/** Logs a Supabase email failure server-side and turns it into a clear message for the user. */
export function emailFailed(where: string, error: AuthError) {
  console.error(`[auth/${where}] email not sent`, { status: error.status, code: error.code, message: error.message });
  if (error.status === 429 || error.code === "over_email_send_rate_limit") {
    return fail("Too many emails sent to this address. Please wait a minute and try again.", 429);
  }
  return fail("We could not send the email right now. Please try again in a moment.", 502);
}
