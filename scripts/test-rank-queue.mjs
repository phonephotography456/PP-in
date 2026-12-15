// Continuous ranking writes against the queue, with the app's retry and pg_cron emulated. Writes prices and reviews and,
// with FAIL=1, breaks the recompute for a while: run it on a DISPOSABLE database only (it needs an active row in cron.job).
//   LOAD_DB=<url> [SECONDS=120] [WRITE_MS=500] [FAIL=1] node scripts/test-rank-queue.mjs
import { execFileSync } from "node:child_process";
import postgres from "postgres";

const env = process.env;
const url = new URL(env.LOAD_DB);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname === "/postgres") throw new Error("LOAD_DB must be a disposable database on this machine.");
const SECONDS = Number(env.SECONDS ?? 120);
const WRITE_MS = Number(env.WRITE_MS ?? 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = postgres(env.LOAD_DB, { max: 6, prepare: false, onnotice: () => {} });
const monitor = postgres(env.LOAD_DB, { max: 1, prepare: false, onnotice: () => {} });
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : "  -> " + extra}`); if (!ok) failed++; };

// With the 30 s interval (0059) the job returns seconds to wait and the cron job has its own function.
const [{ spaced }] = await sql`select to_regprocedure('public.process_package_rank_cron()') is not null as spaced`;
const targets = await sql`select id package_id, photographer_id, service_id from packages where status = 'published' order by random() limit 500`;
await monitor`select public.process_package_rank()`;
const [{ track }] = await monitor`select current_setting('track_functions') track`;
if (track === "none") throw new Error("Set track_functions = all on this database first (ALTER DATABASE … SET track_functions).");
const runsNow = async () => (await monitor`select coalesce(sum(calls), 0)::int calls, coalesce(sum(total_time), 0)::float ms from pg_stat_user_functions where funcname = 'refresh_package_rank'`)[0];
await monitor`select pg_stat_reset()`;

const end = Date.now() + SECONDS * 1000;
const writes = []; // { id: queue id, at: commit time, done?: time the queue no longer held it }
const starts = []; // observed starts of successful runs (rank_state), spaced only
const cpu = [];
let errors = 0, running = true;

async function app() {
  try {
    const [r] = await sql`select public.process_package_rank() as r`;
    for (let wait = r.r, n = 0; spaced && wait > 0 && n < 3 && running; n++) { await sleep(wait * 1000); [{ r: wait }] = await sql`select public.process_package_rank() as r`; }
  } catch { errors++; }
}
const pending = [];
const writer = (async () => {
  while (Date.now() < end) {
    const t = targets[Math.floor(Math.random() * targets.length)];
    const id = await sql.begin(async (tx) => {
      if (Math.random() < 0.6) await tx`update packages set offer_price = offer_price + ${Math.random() < 0.5 ? 1 : -1} where id = ${t.package_id}`;
      else await tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (gen_random_uuid(), ${t.photographer_id}, ${t.service_id}, ${t.package_id}, ${1 + Math.floor(Math.random() * 5)}, 'approved')`;
      return (await tx`select currval(pg_get_serial_sequence('app_private.rank_queue', 'id'))::int id`)[0].id;
    });
    writes.push({ id, at: Date.now() });
    pending.push(app());
    await sleep(WRITE_MS);
  }
})();
const cron = (async () => {
  const every = spaced ? 30_000 : 60_000;
  for (let next = Date.now() + every; next < end; next += every) {
    await sleep(next - Date.now());
    try { if (spaced) await sql`select public.process_package_rank_cron()`; else await sql`select public.process_package_rank()`; } catch { errors++; }
  }
})();
const settle = async () => {
  const [{ min }] = await monitor`select min(id)::int min from app_private.rank_queue`;
  const now = Date.now();
  for (const w of writes) if (!w.done && (min === null || w.id < min)) w.done = now;
  if (spaced) {
    const [{ at }] = await monitor`select extract(epoch from last_run_at)::float at from app_private.rank_state`;
    if (at > 0 && at !== starts.at(-1)) starts.push(at);
  }
};
const watch = (async () => { while (running) { await settle(); await sleep(200); } })();
const load = (async () => {
  while (Date.now() < end) {
    try { cpu.push(parseFloat(execFileSync("docker", ["stats", "--no-stream", "--format", "{{.CPUPerc}}", env.DB_CONTAINER ?? "supabase_db_phonephotography"]).toString())); } catch {}
    await sleep(3000);
  }
})();
let original;
const sabotage = (async () => {
  if (env.FAIL !== "1") return;
  await sleep(SECONDS * 250);
  [{ def: original }] = await monitor`select pg_get_functiondef('public.refresh_package_rank()'::regprocedure) def`;
  await monitor.unsafe("create or replace function public.refresh_package_rank() returns void language plpgsql as $$ begin raise exception 'injected failure'; end $$");
  console.log("-- recompute broken");
  await sleep(SECONDS * 250);
  await monitor.unsafe(original);
  console.log("-- recompute restored");
})();

try {
  await Promise.all([writer, cron, load, sabotage]);
  const drainBy = Date.now() + 100_000;
  while (writes.some((w) => !w.done) && Date.now() < drainBy) {
    if (Date.now() > end + 45_000) await sql`select public.process_package_rank()`.catch(() => {});
    await sleep(500);
  }
} finally {
  if (original) await monitor.unsafe(original);
  running = false;
}
await Promise.all([watch, ...pending]);
await settle();
await sleep(1200); // function statistics are flushed with a delay
const runs = await runsNow();
const delays = writes.filter((w) => w.done).map((w) => (w.done - w.at) / 1000).sort((a, b) => a - b);
const pct = (p) => +(delays[Math.min(delays.length - 1, Math.ceil((p / 100) * delays.length) - 1)] ?? 0).toFixed(1);
const gaps = starts.slice(1).map((s, i) => s - starts[i]);
const order = async () => (await monitor`select md5(string_agg(package_id::text || ':' || position, ',' order by package_id)) h from package_rank`)[0].h;
const queued = await order();
await monitor`select public.refresh_package_rank()`;

console.log({
  mode: spaced ? "30 s interval" : "run per write batch", seconds: SECONDS, writes: writes.length, errors,
  successfulRuns: runs.calls, recomputeMsTotal: Math.round(runs.ms), recomputeShareOfTime: +(runs.ms / 10 / SECONDS).toFixed(1) + "%",
  dbCpuPercentAvg: Math.round(cpu.reduce((a, b) => a + b, 0) / cpu.length),
  delaySeconds: { p50: pct(50), p95: pct(95), max: pct(100) },
  minSecondsBetweenRunStarts: gaps.length ? +Math.min(...gaps).toFixed(1) : null,
});
check("no write lost: every queued change was covered by a run", writes.every((w) => w.done), `${writes.filter((w) => !w.done).length} left`);
check("stored order equals a direct recompute", queued === (await order()));
if (spaced) check("run starts are at least 30 s apart", gaps.every((g) => g >= 30), String(Math.min(...gaps)));
if (spaced && env.FAIL !== "1") check("normal operation: new order within 40 s", pct(100) <= 40, String(pct(100)));
if (env.FAIL === "1") check("failures happened and the queue recovered", errors > 0, String(errors));
await sql.end();
await monitor.end();
process.exit(failed ? 1 : 0);
