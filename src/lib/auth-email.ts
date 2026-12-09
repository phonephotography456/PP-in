import "server-only";
import { sql } from "drizzle-orm";
import type { AuthError } from "@supabase/supabase-js";
import { db } from "@/db";
import { fail } from "@/lib/validate";
import { log } from "@/lib/log";
import { deadline } from "@/lib/deadline";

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
  const rows = await deadline(db.execute<{ confirmed: boolean; role: string | null }>(sql`
    select email_confirmed_at is not null as confirmed, raw_app_meta_data->>'role' as role
    from auth.users where lower(email) = ${email} and deleted_at is null limit 1`), 5000, "account lookup");
  return Array.from(rows)[0] ?? null;
}

type AccountPortal = "customer" | "photographer";
const PORTAL_NAME: Record<AccountPortal, string> = { customer: "user", photographer: "photographer" };

/**
 * Codes are only emailed for an account that belongs to the portal asking for it, so no email is wasted on a
 * wrong-portal or unknown address. Returns the error Response to send instead, or null when the email may go out.
 */
export function wrongPortal(account: Awaited<ReturnType<typeof findAccount>>, portal: unknown) {
  const wanted: AccountPortal = portal === "photographer" ? "photographer" : "customer";
  if (!account) return fail(`We don't see a ${PORTAL_NAME[wanted]} account with this email. Check it or create an account.`, 404);
  if (account.role === wanted) return null;
  const other = account.role === "photographer" || account.role === "customer" ? account.role : null;
  return fail(
    other
      ? `We don't see a ${PORTAL_NAME[wanted]} account with this email. It is registered as a ${PORTAL_NAME[other]}: use the ${PORTAL_NAME[other]} login.`
      : `We don't see a ${PORTAL_NAME[wanted]} account with this email.`,
    404,
  );
}

/** Logs a Supabase email failure server-side and turns it into a clear message for the user. */
export function emailFailed(where: string, error: AuthError) {
  log.error(`[auth/${where}] email not sent`, error);
  if (error.status === 429 || error.code === "over_email_send_rate_limit") {
    return fail("Too many emails sent to this address. Please wait a minute and try again.", 429);
  }
  return fail("We could not send the email right now. Please try again in a moment.", 502);
}
