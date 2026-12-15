"use server";

import { revalidatePath } from "next/cache";
import { withUser } from "@/db/with-user";
import { dbMessage, requireAdmin } from "@/lib/admin";
import { isUuid } from "@/lib/admin-data";
import { Invalidation } from "@/lib/cache-tags";
import { MAX_IMPORT_BYTES, PublishBlocked, importWorkbook, publishDraftTx, type ImportReport } from "@/lib/bulk-import";
import { flush, footprintOf } from "@/lib/invalidate";
import { userLimit } from "@/lib/rate-limit";

export type ImportResult = ImportReport | { fatal: string } | null;

/**
 * Admin uploads the filled template. mode "check": validate only and show every photographer (valid, already exists, error);
 * mode "import": import the valid ones and leave the rest out.  Imported photographers stay pending and packages stay draft (see lib/bulk-import.ts). */
export async function importPhotographers(_: ImportResult, fd: FormData): Promise<ImportResult> {
  const admin = await requireAdmin(true);
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { fatal: "Choose the filled .xlsx template." };
  if (file.size > MAX_IMPORT_BYTES) return { fatal: "The file is larger than 1 MB." };
  if (!(await userLimit(`bulk-import:${admin.id}`, 10, 60_000)).ok) return { fatal: "Too many imports. Wait a minute and try again." };
  const report = await importWorkbook(admin.id, Buffer.from(await file.arrayBuffer()), { dryRun: fd.get("mode") === "check", skipInvalid: fd.get("mode") === "import" });
  if (report.imported) revalidatePath("/admin", "layout");
  return report;
}

/** Publish one draft: approve it and publish its packages that have a banner (see publishDraftTx). It then moves to the Photographers page. */
export async function publishDraft(_: { ok?: string; error?: string } | null, fd: FormData): Promise<{ ok?: string; error?: string }> {
  const admin = await requireAdmin(true);
  const id = fd.get("id");
  if (!isUuid(id)) return { error: "Invalid photographer." };
  const inv = new Invalidation();
  try {
    const ok = await withUser(admin.id, async (tx) => {
      const message = await publishDraftTx(tx, id);
      inv.photographer(await footprintOf(tx, { id }));
      return message;
    });
    revalidatePath("/admin", "layout");
    await flush(inv, "action");
    return { ok };
  } catch (e) {
    return { error: e instanceof PublishBlocked ? e.message : dbMessage(e) };
  }
}
