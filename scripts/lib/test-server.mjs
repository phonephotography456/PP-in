// An isolated `next start` for the browser/SEO test scripts (test-seo.mjs, test-public.mjs). Test tooling only.
//
// What it guarantees:
//  1. It never reuses a server it did not start: if the port is busy the run stops (set TEST_REUSE_SERVER=1 to opt in, e.g.
//     to test against `next dev`). A stale server used to make the "restart the server" steps of test-seo a no-op.
//  2. The server can never write to a real R2 bucket: scripts/r2-stub.cjs is preloaded and the R2 keys are invalid.
//  3. The build's on-disk render caches (.next/server/route-cache, .next/cache/fetch-cache) are snapshotted before the run
//     and put back afterwards, so pages the run rendered from its fixtures (zzt… / zzs…) never reach the next test. It also
//     refuses to start if those caches already hold fixture pages from an earlier, interrupted run (rebuild to clear them).
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CACHE_DIRS = [".next/server/route-cache", ".next/cache/fetch-cache"];
/** Slugs the test fixtures use: "zzt" (test-public) or "zzs" (test-seo) + a base-36 timestamp. */
const FIXTURE = /zz[st][0-9a-z]{8}/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findFixture(dir) {
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (FIXTURE.test(name)) return p;
    if (statSync(p).isDirectory()) { const hit = findFixture(p); if (hit) return hit; }
    else if (FIXTURE.test(readFileSync(p, "latin1"))) return p;
  }
  return null;
}

export function createTestServer({ port }) {
  const app = `http://localhost:${port}`;
  const stub = fileURLToPath(new URL("../r2-stub.cjs", import.meta.url)).replaceAll("\\", "/");
  const up = () => fetch(app).then(() => true, () => false);
  let child, workDir, began = false, reused = false;

  /** Before seeding anything: port must be free, caches must be clean; takes the cache snapshot. */
  async function begin() {
    if (await up()) {
      if (process.env.TEST_REUSE_SERVER !== "1") throw new Error(`Port ${port} is already in use. Stop that server (or choose another TEST_PORT); TEST_REUSE_SERVER=1 reuses it on purpose.`);
      reused = true;
      began = true;
      return;
    }
    for (const dir of CACHE_DIRS) {
      const hit = findFixture(resolve(dir));
      if (hit) throw new Error(`The build cache holds pages of an earlier test run (${hit}). Run \`npm run build\` to get a clean build, then try again.`);
    }
    workDir = mkdtempSync(join(tmpdir(), "pp-test-server-"));
    for (const dir of CACHE_DIRS) if (existsSync(resolve(dir))) cpSync(resolve(dir), join(workDir, "snapshot", dir), { recursive: true });
    began = true;
  }

  async function start() {
    if (reused) return;
    const nodeOptions = [process.env.NODE_OPTIONS, `--require ${stub}`].filter(Boolean).join(" ");
    child = spawn("npx", ["next", "start", "-p", String(port)], {
      shell: true, stdio: "ignore",
      env: { ...process.env, NODE_OPTIONS: nodeOptions, R2_STUB_DIR: join(workDir, "r2"), R2_ACCESS_KEY_ID: "invalid", R2_SECRET_ACCESS_KEY: "invalid" },
    });
    for (let i = 0; i < 120 && !(await up()); i++) await sleep(500);
  }

  async function stop() {
    if (reused || !child) return;
    await new Promise((done) => spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { shell: true, stdio: "ignore" }).on("exit", done));
    for (let i = 0; i < 40 && (await up()); i++) await sleep(500);
    child = undefined;
  }

  /** End of the run: stop the server, then put the build caches back exactly as they were. */
  async function finish() {
    if (!began) return;
    await stop();
    if (!workDir) return;
    for (const dir of CACHE_DIRS) {
      rmSync(resolve(dir), { recursive: true, force: true });
      if (existsSync(join(workDir, "snapshot", dir))) cpSync(join(workDir, "snapshot", dir), resolve(dir), { recursive: true });
    }
    rmSync(workDir, { recursive: true, force: true });
    workDir = undefined;
  }

  return { up, begin, start, stop, restart: async () => { await stop(); await start(); }, finish };
}
