// Upload, read, copy and delete against a real S3 API, through the app's own src/lib/r2.ts. Touches only the two
// objects it creates, under the all-zero owner id, and removes them.
//   Rehearsal on the local Supabase S3 endpoint (nothing leaves this machine):
//     npx supabase status -o env > <file outside the repo>
//     node --env-file=<that file> scripts/test-r2-live.mjs --local
//   Cloudflare R2, with a separate TEST bucket and a token limited to that bucket (never the app's bucket):
//     R2_ACCOUNT_ID=… R2_TEST_ACCESS_KEY_ID=… R2_TEST_SECRET_ACCESS_KEY=… R2_TEST_BUCKET=… R2_TEST_PUBLIC_URL=… \
//       node --env-file=.env.local scripts/test-r2-live.mjs --yes
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (specifier.startsWith("@/")) return next(pathToFileURL(`src/${specifier.slice(2)}.ts`).href, context);
    return next(specifier, context);
  },
});

const local = process.argv.includes("--local");
const env = process.env;
const stop = (why) => { console.error(why); process.exit(1); };
const need = (name) => env[name]?.replace(/^"|"$/g, "") || stop(`Missing ${name}.`);

const BUCKET = local ? "pp-r2-rehearsal" : need("R2_TEST_BUCKET");
if (!local) {
  if (BUCKET === env.R2_BUCKET) stop("R2_TEST_BUCKET is the app's own bucket. Use a separate test bucket.");
  if (need("R2_TEST_PUBLIC_URL") === env.R2_PUBLIC_URL) stop("R2_TEST_PUBLIC_URL is the app's own public URL.");
  if (!process.argv.includes("--yes")) stop(`This writes to the real bucket "${BUCKET}". Re-run with --yes.`);
}

const { S3Client, CreateBucketCommand, HeadObjectCommand } = await import("@aws-sdk/client-s3");
if (local) {
  const s3Url = new URL(need("STORAGE_S3_URL"));
  if (!["127.0.0.1", "localhost"].includes(s3Url.hostname)) stop("--local only talks to this machine.");
  const send = S3Client.prototype.send;
  S3Client.prototype.send = function (command, ...rest) {
    this.config.endpoint = async () => ({ protocol: s3Url.protocol, hostname: s3Url.hostname, port: Number(s3Url.port), path: s3Url.pathname });
    this.config.region = async () => need("S3_PROTOCOL_REGION");
    this.config.forcePathStyle = true;
    return send.call(this, command, ...rest);
  };
}
Object.assign(env, local
  ? { R2_ACCOUNT_ID: "local", R2_ACCESS_KEY_ID: need("S3_PROTOCOL_ACCESS_KEY_ID"), R2_SECRET_ACCESS_KEY: need("S3_PROTOCOL_ACCESS_KEY_SECRET"), R2_PUBLIC_URL: `${need("API_URL")}/storage/v1/object/public/${BUCKET}` }
  : { R2_ACCESS_KEY_ID: need("R2_TEST_ACCESS_KEY_ID"), R2_SECRET_ACCESS_KEY: need("R2_TEST_SECRET_ACCESS_KEY"), R2_PUBLIC_URL: env.R2_TEST_PUBLIC_URL });
env.R2_BUCKET = BUCKET;

if (local) {
  // Public bucket, so the public URL works like R2's.
  const made = await fetch(`${need("API_URL")}/storage/v1/bucket`, {
    method: "POST",
    headers: { Authorization: `Bearer ${need("SERVICE_ROLE_KEY")}`, apikey: need("SERVICE_ROLE_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
  });
  if (!made.ok && made.status !== 409 && !(await made.text()).includes("already exists")) stop(`Could not create the local bucket (${made.status}).`);
}

const { copyKey, deleteKey, keyFromUrl, objectKey, publicUrl, putImage, r2Configured } = await import(pathToFileURL("src/lib/r2.ts").href);
const sharp = (await import("sharp")).default;

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : "  -> " + extra}`); if (!ok) failed++; };
const probe = new S3Client({ region: "auto", endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } });
const head = (Key) => probe.send(new HeadObjectCommand({ Bucket: BUCKET, Key })).catch((e) => (e.$metadata?.httpStatusCode === 404 ? null : Promise.reject(e)));
const read = async (key) => { const r = await fetch(publicUrl(key)); return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), body: Buffer.from(await r.arrayBuffer()) }; };

const OWNER = "00000000-0000-4000-8000-000000000000";
const image = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#e11" } }).webp().toBuffer();
const original = objectKey("packages", OWNER, crypto.randomUUID());
const copy = objectKey("packages", OWNER, crypto.randomUUID());
try {
  check("configured", r2Configured());
  await putImage(original, image);
  const stored = await head(original);
  check("upload: object stored with size, type and immutable cache header", stored?.ContentLength === image.length && stored.ContentType === "image/webp" && /immutable/.test(stored.CacheControl ?? ""), JSON.stringify(stored && { n: stored.ContentLength, t: stored.ContentType, c: stored.CacheControl }));
  const got = await read(original);
  check("public URL: same bytes, image/webp", got.status === 200 && got.body.equals(image) && got.type === "image/webp", `${got.status} ${got.type}`);
  console.log(`      public cache-control: ${got.cache}`);
  check("stored URL maps back to its key", keyFromUrl(publicUrl(original)) === original);
  await copyKey(original, copy);
  const copied = await head(copy);
  check("copy: server-side copy keeps type and cache header", copied?.ContentLength === image.length && copied.ContentType === "image/webp" && /immutable/.test(copied.CacheControl ?? ""));
  check("copy: public URL serves the same bytes", (await read(copy)).body.equals(image));
  await deleteKey(original);
  check("delete: original gone, copy untouched", (await head(original)) === null && (await head(copy)) !== null);
  await deleteKey(original);
  check("delete: deleting a missing object is not an error", true);
} finally {
  for (const key of [original, copy]) await deleteKey(key).catch((e) => { failed++; console.error("cleanup failed", key, e.message); });
}
check("nothing left behind", (await head(original)) === null && (await head(copy)) === null);
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
