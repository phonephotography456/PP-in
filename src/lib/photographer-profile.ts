import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { User } from "@supabase/supabase-js";
import { db } from "@/db";
import { withUser } from "@/db/with-user";
import { photographers, serviceReviews } from "@/db/schema";

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "photographer";

/**
 * Creates the pending-approval photographer profile for a verified photographer account.
 * Idempotent (unique user_id); runs under RLS as the user. Data comes from signup metadata.
 */
export async function ensurePhotographerProfile(user: User) {
  // Email signup stores business_name; Google sign-up only has the Google profile name.
  const meta = user.user_metadata ?? {};
  const name = String(meta.business_name || meta.full_name || meta.name || "").trim() || "New Photographer";
  const phone = String(user.user_metadata?.phone ?? "").trim() || null;
  // No ON CONFLICT: Postgres also applies SELECT policies to the new row for ON CONFLICT,
  // and owner-read cannot see a row that does not exist yet. Check first, tolerate a race.
  try {
    await withUser(user.id, async (tx) => {
      const existing = await tx.select({ id: photographers.id }).from(photographers).where(eq(photographers.userId, user.id)).limit(1);
      if (existing.length) return;
      await tx.insert(photographers).values({
        id: randomUUID(),
        userId: user.id,
        businessName: name.slice(0, 150),
        slug: `${slugify(name)}-${randomBytes(3).toString("hex")}`,
        email: user.email ?? null,
        phone,
        status: "pending",
      });
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "23505") throw e; // concurrent request created it
  }
}

/** True when the account has written a review, i.e. it is really used as a customer account. Server-only read. */
export async function hasCustomerActivity(userId: string) {
  const rows = await db.select({ id: serviceReviews.id }).from(serviceReviews).where(eq(serviceReviews.reviewerUserId, userId)).limit(1);
  return rows.length > 0;
}

/**
 * Turns a brand-new Google account created from the photographer page into a photographer. Only flips customer to
 * photographer (never touches admin). Runs on the server-only connection: app_metadata is not writable by users.
 */
export async function claimPhotographerRole(userId: string) {
  await db.execute(sql`
    update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"photographer"}'::jsonb
    where id = ${userId} and raw_app_meta_data->>'role' = 'customer'`);
}
