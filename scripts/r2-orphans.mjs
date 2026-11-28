// Finds R2 objects that no database row references any more and (only with --delete) removes them.
// Covers what the app cannot clean up inline: rows removed by database cascades or directly in Supabase, uploads whose
// form was never saved, and crashes between commit and file cleanup.
//
//   node scripts/r2-orphans.mjs            dry run: lists orphans, deletes nothing
//   node scripts/r2-orphans.mjs --delete   deletes the listed orphans
//
// Safety:
//  * Run it only with the DATABASE_URL that owns R2_BUCKET. A bucket shared with another environment (e.g. local dev
//    and production) would see the other environment's files as orphans.
//  * Only keys the app itself generates are considered; anything else in the bucket is left alone.
//  * Objects younger than 24 hours are skipped, so an upload whose row is still being saved is never touched.
//  * Every image column is checked, including rows the public cannot see (pending, rejected, inactive).
import { config } from "dotenv";
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const { DATABASE_URL, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL } = process.env;
if (!DATABASE_URL || !R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !R2_PUBLIC_URL) {
  throw new Error("DATABASE_URL and the R2_* variables are required.");
}
const DELETE = process.argv.includes("--delete");
const GRACE_MS = 24 * 60 * 60 * 1000;
const BASE = R2_PUBLIC_URL.replace(/\/+$/, "");
// Same key shapes as src/lib/r2.ts.
const U = "[0-9a-f-]{36}";
const KEY = new RegExp(`^(((packages|portfolio)/${U}/${U}|profile/${U}/(photo|logo|banner))/${U}|banners/${U})\\.webp$`);

const sql = postgres(DATABASE_URL, { max: 1, prepare: false });
const s3 = new S3Client({
  region: "auto", endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
});

try {
  const rows = await sql`
    select image_url as u from package_images
    union select image_url from portfolio_images
    union select unnest(array[profile_photo_url, logo_url, banner_url]) from photographers
    union select image_url from homepage_banners
    union select image_url from homepage_featured_items
    union select image_url from states
    union select image_url from cities
    union select logo_url from smartphone_brands
    union select featured_image_url from blog_posts
    union select banner_image_url from landing_pages
    union select jsonb_path_query(content, 'strict $.**.attrs.src') #>> '{}' from blog_posts
    union select jsonb_path_query(content, 'strict $.**.attrs.src') #>> '{}' from landing_pages`;
  const used = new Set(rows.map((r) => r.u).filter((u) => u?.startsWith(BASE + "/")).map((u) => u.slice(BASE.length + 1)));

  const objects = [];
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, ContinuationToken: token }));
    objects.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  const cutoff = Date.now() - GRACE_MS;
  const orphans = objects.filter((o) => KEY.test(o.Key) && !used.has(o.Key) && o.LastModified && o.LastModified.getTime() < cutoff);
  console.log(`bucket ${R2_BUCKET}: ${objects.length} objects, ${used.size} referenced by the database (${new URL(DATABASE_URL).hostname}), ${orphans.length} orphaned (older than 24 h)`);
  for (const o of orphans) console.log(`  ${o.Key}  ${o.LastModified.toISOString()}  ${o.Size} B`);

  if (!DELETE) console.log(orphans.length ? "\nDry run: nothing deleted. Re-run with --delete to remove them." : "");
  else {
    for (let i = 0; i < orphans.length; i += 1000) {
      const batch = orphans.slice(i, i + 1000).map((o) => ({ Key: o.Key }));
      const res = await s3.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET, Delete: { Objects: batch, Quiet: true } }));
      for (const e of res.Errors ?? []) console.error(`  failed: ${e.Key} ${e.Message}`);
    }
    console.log(`Deleted ${orphans.length} orphaned objects.`);
  }
} finally {
  await sql.end();
}
