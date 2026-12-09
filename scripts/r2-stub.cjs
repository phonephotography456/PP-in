/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS preload */
// Test-only preload: NODE_OPTIONS="--require ./scripts/r2-stub.cjs" R2_STUB_LOG=<file>. Records every R2 command to the
// log and answers success without any network call, so upload tests never touch a real bucket.
const { appendFileSync } = require("node:fs");
const { S3Client } = require("@aws-sdk/client-s3");
const log = process.env.R2_STUB_LOG;
if (log) S3Client.prototype.send = async (cmd) => (appendFileSync(log, `${cmd.constructor.name} ${cmd.input.Key}\n`), {});
