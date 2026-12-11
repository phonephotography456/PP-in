import { revalidatePath } from "next/cache";
import { and, count, eq, inArray, max, ne, sql } from "drizzle-orm";
import { packageImages, packages, photographers, portfolioImages, portfolioSegments } from "@/db/schema";
import { withUser } from "@/db/with-user";
import { dbMessage } from "@/lib/admin";
import { isUuid } from "@/lib/admin-data";
import { getUser, roleOf } from "@/lib/auth";
import { sameOrigin } from "@/lib/csrf";
import { ImageRejected, MAX_UPLOAD_BYTES, processImage } from "@/lib/image";
import { MAX_PACKAGE_IMAGES, MAX_PORTFOLIO_IMAGES, actingTarget } from "@/lib/photographer";
import { Invalidation } from "@/lib/cache-tags";
import { flush, footprintOf } from "@/lib/invalidate";
import { userLimit } from "@/lib/rate-limit";
import { deleteKey, objectKey, publicUrl, purgeUrls, putImage, r2Configured } from "@/lib/r2";
import { log } from "@/lib/log";

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
const json = (status: number, body: object) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const PROFILE_SLOTS = {
  profile_photo: { slot: "photo", column: "profilePhotoUrl" },
  logo: { slot: "logo", column: "logoUrl" },
  banner: { slot: "banner", column: "bannerUrl" },
} as const;

/**
 * POST multipart: kind = "package" | "portfolio" (targetId = package id | segment id)
 * or "profile_photo" | "logo" | "banner" (always the caller's own profile; replaces the current image), file = image.
 * Order: verify identity → validate bytes → store in R2 → DB checks + insert under RLS → commit.
 * The network upload happens before the write transaction, so no row lock or pooled connection is held while it runs.
 * If a check or the insert fails, the stored object is removed.
 */
export async function POST(req: Request) {
  const stored: { key?: string; committing?: boolean } = {};
  try {
    if (!sameOrigin(req.headers)) fail(403, "Cross-site request blocked.");

    const user = await getUser();
    if (!user) fail(401, "Sign in to upload images.");
    // An admin adding a photographer uploads for that photographer (see actingTarget); everyone else only for themselves.
    const acting = await actingTarget();
    if (!acting && roleOf(user) !== "photographer") fail(403, "Only photographers can upload images.");
    const mine = acting ? eq(photographers.id, acting.id) : eq(photographers.userId, user!.id);
    if (!r2Configured()) fail(503, "Image storage is not configured.");
    if (!(await userLimit(`upload:${user!.id}`, 60, 60_000)).ok) fail(429, "Too many uploads. Wait a minute and try again.");

    const length = Number(req.headers.get("content-length"));
    if (!Number.isFinite(length) || length <= 0) fail(411, "Content-Length is required.");
    if (length > MAX_UPLOAD_BYTES + 64 * 1024) fail(413, "Image is larger than 5 MB.");

    const form = await req.formData().catch(() => fail(400, "Invalid upload."));
    const kind = form.get("kind");
    const targetId = form.get("targetId");
    const file = form.get("file");
    const profileSlot = typeof kind === "string" && Object.hasOwn(PROFILE_SLOTS, kind) ? PROFILE_SLOTS[kind as keyof typeof PROFILE_SLOTS] : null;
    if (!profileSlot && kind !== "package" && kind !== "portfolio") fail(400, "Invalid upload target.");
    if (!profileSlot && !isUuid(targetId)) fail(400, "Invalid upload target.");
    if (!(file instanceof File)) fail(400, "Choose an image file.");
    if ((file as File).size > MAX_UPLOAD_BYTES) fail(413, "Image is larger than 5 MB.");

    const webp = await processImage(Buffer.from(await (file as File).arrayBuffer()));
    const target = profileSlot ? "" : (targetId as string).toLowerCase(); // stored keys are lowercase (see r2.ts KEY)
    const replaced: { url?: string; owner?: string } = {}; // old profile image, removed after commit
    const replacedPackage: { urls: string[]; owner?: string } = { urls: [] }; // old package banner, removed after commit

    // The object key is built from the caller's own profile id (read under RLS), never from client input.
    const [owner] = await withUser(user!.id, (tx) => tx.select({ id: photographers.id }).from(photographers).where(mine).limit(1));
    if (!owner) fail(404, "Photographer profile not found.");
    const key = profileSlot ? objectKey("profile", owner.id, profileSlot.slot) : objectKey(kind === "package" ? "packages" : "portfolio", owner.id, target);
    const url = publicUrl(key);
    stored.key = key; // set before the upload: a half-finished one is removed too
    await putImage(key, webp);

    const inv = new Invalidation();
    const result = await withUser(user!.id, async (tx) => {
      // FOR UPDATE: two concurrent replacements of the same slot run one after the other, so no old file is missed.
      const [me] = await tx.select({ id: photographers.id, status: photographers.status, profilePhotoUrl: photographers.profilePhotoUrl, logoUrl: photographers.logoUrl, bannerUrl: photographers.bannerUrl })
        .from(photographers).where(mine).limit(1).for("update");
      if (!me) return fail(404, "Photographer profile not found.");

      let message = "Image uploaded.";
      let id: string;
      if (profileSlot) {
        if (me.status === "rejected" || me.status === "inactive") return fail(403, "This account can no longer change profile images.");
        id = me.id;
        await tx.update(photographers).set({ [profileSlot.column]: url }).where(eq(photographers.id, me.id));
        const old = me[profileSlot.column];
        if (old) { replaced.url = old; replaced.owner = me.id; }
        message = old ? "Image replaced." : "Image uploaded.";
      } else if (kind === "package") {
        const [pkg] = await tx.select({ status: packages.status }).from(packages).where(and(eq(packages.id, target), eq(packages.photographerId, me.id)));
        if (!pkg) return fail(404, "Package not found.");
        if (pkg.status === "inactive") return fail(403, "This package was deactivated by an admin.");
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${target}, 0))`);
        const old = await tx.select({ id: packageImages.id, url: packageImages.imageUrl, sortOrder: packageImages.sortOrder }).from(packageImages).where(eq(packageImages.packageId, target));
        // replace=1 swaps the banner in one transaction: the new row goes in before the old one is deleted, so a live
        // package never has zero images (the DB refuses that) and the swap works on published packages too.
        const replace = form.get("replace") === "1" && old.length > 0;
        if (!replace && old.length >= MAX_PACKAGE_IMAGES) return fail(409, "A package has one banner image. Use Replace to change it.");
        const top = Math.max(-1, ...old.map((o) => o.sortOrder));
        [{ id }] = await tx.insert(packageImages).values({ packageId: target, imageUrl: url, sortOrder: replace ? Math.min(...old.map((o) => o.sortOrder)) : top + 1 }).returning({ id: packageImages.id });
        if (replace) {
          await tx.delete(packageImages).where(inArray(packageImages.id, old.map((o) => o.id)));
          replacedPackage.urls = old.map((o) => o.url);
          replacedPackage.owner = me.id;
          message = "Banner replaced.";
          // A photographer's new banner on a live package goes back to review, like any edit of a live package.
          if (!acting && pkg.status === "published") {
            await tx.update(packages).set({ status: "pending_review" }).where(eq(packages.id, target));
            message = "Banner replaced and sent for approval.";
          }
        }
        // An admin adding a package for an approved photographer publishes it once its banner is in (the DB requires one).
        if (acting && me.status === "approved" && pkg.status === "draft") {
          await tx.update(packages).set({ status: "published" }).where(eq(packages.id, target));
          message = replace ? "Banner replaced. Package published." : "Image uploaded. Package published.";
        }
      } else {
        const [seg] = await tx.select({ id: portfolioSegments.id }).from(portfolioSegments).where(and(eq(portfolioSegments.id, target), eq(portfolioSegments.photographerId, me.id)));
        if (!seg) return fail(404, "Segment not found.");
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"portfolio:" + me.id}, 0))`);
        const [{ total }] = await tx.select({ total: count() }).from(portfolioImages)
          .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
          .where(and(eq(portfolioSegments.photographerId, me.id), ne(portfolioImages.status, "inactive")));
        if (total >= MAX_PORTFOLIO_IMAGES) return fail(409, `Your portfolio is limited to ${MAX_PORTFOLIO_IMAGES} images.`);
        const [{ top }] = await tx.select({ top: max(portfolioImages.sortOrder) }).from(portfolioImages).where(eq(portfolioImages.segmentId, target));
        // An admin uploading for a photographer is the reviewer: the image is approved right away.
        [{ id }] = await tx.insert(portfolioImages).values({ segmentId: target, imageUrl: url, sortOrder: (top ?? -1) + 1, ...(acting ? { status: "approved" as const } : {}) }).returning({ id: portfolioImages.id });
        message = acting ? "Image uploaded and approved." : "Image uploaded. It appears publicly after admin review.";
      }
      inv.photographer(await footprintOf(tx, { id: me.id })); // portfolio / package / profile images change this photographer's pages only
      stored.committing = true; // from here a failure may be a lost COMMIT reply: the row can exist
      return { id, url, message };
    });
    delete stored.key; // committed and referenced: nothing later may remove it

    if (replaced.url) await purgeUrls([replaced.url], replaced.owner!); // after commit; never fails the request
    if (replacedPackage.urls.length) await purgeUrls(replacedPackage.urls, replacedPackage.owner!);
    revalidatePath("/photographer", "layout");
    if (acting) revalidatePath("/admin/photographers");
    await flush(inv, "route");
    return json(201, { ok: true, ...result });
  } catch (e) {
    // A check or insert failed after the upload: remove the orphan. A failed COMMIT keeps the file, because the database
    // may have applied it; scripts/r2-orphans.mjs sweeps it later if no row references it.
    if (stored.key && !stored.committing) await deleteKey(stored.key).catch(() => {});
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    if (e instanceof ImageRejected) return json(415, { error: e.message });
    const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "42501") return json(403, { error: "This account cannot change images right now." });
    if (code === "P0001") return json(409, { error: dbMessage(e) });
    log.error("upload failed", e);
    return json(500, { error: "Upload failed. Try again." });
  }
}
