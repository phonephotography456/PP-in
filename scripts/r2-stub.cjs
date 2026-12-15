/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS preload */
// Test-only preload: NODE_OPTIONS="--require ./scripts/r2-stub.cjs" so upload tests never touch a real bucket.
//   R2_STUB_LOG=<file>  records every R2 command.
//   R2_STUB_DIR=<dir>   also keeps the objects as files there: put, copy, delete and list work, and a fetch of
//                       R2_PUBLIC_URL/<key> is answered from them. Preload it in the app server and the test alike.
const { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { S3Client } = require("@aws-sdk/client-s3");

const log = process.env.R2_STUB_LOG;
const dir = process.env.R2_STUB_DIR;
const file = (key) => join(dir, encodeURIComponent(key));

function store(cmd) {
  const i = cmd.input;
  const name = cmd.constructor.name;
  if (name === "PutObjectCommand") writeFileSync(file(i.Key), i.Body);
  else if (name === "CopyObjectCommand") copyFileSync(file(decodeURIComponent(i.CopySource).slice(i.Bucket.length + 1)), file(i.Key));
  else if (name === "DeleteObjectCommand") rmSync(file(i.Key), { force: true });
  else if (name === "DeleteObjectsCommand") for (const o of i.Delete.Objects) rmSync(file(o.Key), { force: true });
  else if (name === "ListObjectsV2Command") return { Contents: readdirSync(dir).map((f) => ({ Key: decodeURIComponent(f) })).filter((o) => o.Key.startsWith(i.Prefix ?? "")) };
  return {};
}

if (log || dir) {
  if (dir) mkdirSync(dir, { recursive: true });
  S3Client.prototype.send = async (cmd) => {
    if (log) appendFileSync(log, `${cmd.constructor.name} ${cmd.input.Key}\n`);
    return dir ? store(cmd) : {};
  };
}

if (dir) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
    if (!base || !url.startsWith(`${base}/`)) return realFetch(input, init);
    const path = file(url.slice(base.length + 1).split("?")[0]);
    if (!existsSync(path)) return new Response("Not found", { status: 404 });
    const head = (init?.method ?? input?.method) === "HEAD";
    return new Response(head ? null : readFileSync(path), { headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable" } });
  };
}
