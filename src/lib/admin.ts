import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { packageImages, packages, photographers, portfolioImages, portfolioSegments } from "@/db/schema";
import { withUser } from "@/db/with-user";
import { requireRole } from "@/lib/auth";

/** Verified admin or redirect. Every admin page query and server action goes through this. */
export const requireAdmin = (strict = false) => requireRole("admin", "/login", strict);

/** Admin check + transaction as the admin's own JWT, so RLS (is_admin()) is enforced by Postgres too. */
export async function asAdmin<T>(fn: Parameters<typeof withUser<T>>[1], strict = false) {
  const admin = await requireAdmin(strict);
  return withUser(admin.id, fn);
}

type Tx = Parameters<Parameters<typeof withUser>[1]>[0];

/**
 * Approves a photographer and, in the same transaction, publishes the packages it submitted for review (those with a
 * banner image; the DB refuses to publish one without) and approves its pending portfolio images, so a new sign-up is
 * one approval. Later edits and uploads are reviewed one by one. Returns the message, or null if the photographer does not exist.
 */
export async function approvePhotographer(tx: Tx, photographerId: string) {
  const rows = await tx.update(photographers).set({ status: "approved" }).where(eq(photographers.id, photographerId)).returning({ id: photographers.id });
  if (!rows.length) return null;
  const published = await tx.update(packages).set({ status: "published" })
    .where(and(eq(packages.photographerId, photographerId), eq(packages.status, "pending_review"),
      sql`exists (select 1 from ${packageImages} where ${packageImages.packageId} = ${packages.id})`))
    .returning({ id: packages.id });
  const approvedImages = await tx.update(portfolioImages).set({ status: "approved" })
    .where(and(eq(portfolioImages.status, "pending_review"),
      sql`exists (select 1 from ${portfolioSegments} where ${portfolioSegments.id} = ${portfolioImages.segmentId} and ${portfolioSegments.photographerId} = ${photographerId})`))
    .returning({ id: portfolioImages.id });
  const also = [
    published.length && `${published.length} package${published.length > 1 ? "s" : ""} published`,
    approvedImages.length && `${approvedImages.length} image${approvedImages.length > 1 ? "s" : ""} approved`,
  ].filter(Boolean).join(", ");
  return `Photographer approved.${also ? ` ${also}.` : ""}`;
}

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);

/** Turns a Postgres error into a message that is safe and useful to show an admin. */
export function dbMessage(e: unknown): string {
  const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = err.cause?.code ?? err.code;
  const msg = err.cause?.message ?? err.message ?? "";
  if (code === "23505") return "That name or slug already exists.";
  if (code === "23503") return "This record is still referenced elsewhere. Deactivate it instead.";
  if (code === "42501") return "Not authorized.";
  if (code === "P0001") return msg; // RAISE EXCEPTION from our triggers (e.g. missing package banner)
  if (code === "22P02") return "Invalid value.";
  return "Something went wrong. Try again.";
}
