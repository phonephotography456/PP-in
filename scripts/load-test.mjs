// Concurrent-traffic test against a running production build on a DISPOSABLE database (see "Load test" in
// PP_IN_DATABASE_FINAL_SIGNOFF.md). Writes prices and reviews straight into that database, as the app would.
//   LOAD_DB=<url of the disposable db> APP_URL=http://localhost:3107 ADMIN_EMAIL=… ADMIN_PASSWORD=… \
//   STAGES=5,25,50 SECONDS=45 WRITERS=0 (no ranking writes) OUT=<file.json> node scripts/load-test.mjs
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import postgres from "postgres";

const env = process.env;
const APP = env.APP_URL ?? "http://localhost:3107";
const url = new URL(env.LOAD_DB);
const DB = url.pathname.slice(1);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || DB === "postgres") throw new Error("LOAD_DB must be a disposable database on this machine.");
const STAGES = (env.STAGES ?? "5,25,50").split(",").map(Number);
const SECONDS = Number(env.SECONDS ?? 45);

const sql = postgres(env.LOAD_DB, { max: 6, prepare: false, onnotice: () => {} });
const monitor = postgres(env.LOAD_DB, { max: 1, prepare: false });

const places = await sql`select st.slug state, c.slug city, c.id city_id, st.id state_id from cities c join states st on st.id = c.state_id
  where c.is_active and st.is_active and exists (select 1 from photographers p where p.city_id = c.id and p.status = 'approved') limit 60`;
const services = await sql`select id, slug from services where status = 'active'`;
const profiles = await sql`select distinct p.slug from photographers p join packages k on k.photographer_id = p.id and k.status = 'published' where p.status = 'approved' limit 1500`;
const targets = await sql`select k.id package_id, k.photographer_id, k.service_id from packages k where k.status = 'published' order by random() limit 2000`;

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const int = (n) => 1 + Math.floor(Math.random() * n);

let cookie = "";
if (env.ADMIN_EMAIL) {
  const res = await fetch(`${APP}/api/auth/login`, { method: "POST", headers: { origin: APP, "content-type": "application/json" }, body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD, portal: "admin" }) });
  if (!res.ok) throw new Error(`Admin login failed: ${res.status}`);
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/** name, share of traffic, path */
const SCENARIOS = [
  ["public search", 20, () => `/search?service=${pick(services).slug}&page=${int(8)}`],
  ["package search (filters)", 15, () => `/search?state=${pick(places).state}&level=${pick(["basic", "standard", "premium"])}&price=${pick(["", "lp", "mid", "luxury"])}&service=${pick(services).slug}`],
  ["city listing", 25, () => { const p = pick(places); return `/phone-photographers/${p.state}/${p.city}${Math.random() < 0.5 ? "" : `/${pick(services).slug}`}`; }],
  ["photographer profile", 30, () => `/phone-photographers/p/${pick(profiles).slug}`],
  ...(cookie ? [["admin operations", 10, () => pick([`/admin/packages?page=${int(20)}`, `/admin/photographers?page=${int(20)}`, `/admin/photographers?tab=reviews&rpage=${int(20)}`, "/admin/dashboard", "/admin/ranking"])]] : []),
];
const TOTAL = SCENARIOS.reduce((n, s) => n + s[1], 0);
const scenario = () => { let r = Math.random() * TOTAL; return SCENARIOS.find((s) => (r -= s[1]) < 0); };

async function visit(stats) {
  const [name, , path] = scenario();
  const target = path();
  const start = performance.now();
  let problem = "";
  try {
    const res = await fetch(APP + target, { headers: name === "admin operations" ? { cookie } : {}, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    const body = await res.text();
    if (res.status !== 200) problem = `HTTP ${res.status}`;
    else if (/temporarily unavailable|id="__next_error__"|\$RX\("[^"]+","\d+/.test(body)) problem = "error page with HTTP 200";
  } catch (e) {
    problem = e.name;
  }
  const s = (stats[name] ??= { times: [], errors: {} });
  s.times.push(performance.now() - start);
  if (problem) s.errors[problem] = (s.errors[problem] ?? 0) + 1;
}

/** One ranking write as the app makes it: the write, then the queued recompute. */
async function write(stats) {
  const t = pick(targets);
  const start = performance.now();
  let writeMs, problem = "";
  try {
    if (Math.random() < 0.6) await sql`update packages set offer_price = offer_price + ${Math.random() < 0.5 ? 1 : -1} where id = ${t.package_id}`;
    else await sql`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (gen_random_uuid(), ${t.photographer_id}, ${t.service_id}, ${t.package_id}, ${int(5)}, 'approved')`;
    writeMs = performance.now() - start;
    await sql`select public.process_package_rank()`;
    (stats["ranking: write to new order"] ??= { times: [], errors: {} }).times.push(performance.now() - start);
    (stats["ranking: the write itself"] ??= { times: [], errors: {} }).times.push(writeMs);
  } catch (e) {
    problem = e.code ?? e.name;
    const s = (stats["ranking: write to new order"] ??= { times: [], errors: {} });
    s.errors[problem] = (s.errors[problem] ?? 0) + 1;
  }
}

/** CPU seconds and memory of the process listening on the app port (Windows). */
function server() {
  try {
    const out = execFileSync("powershell", ["-NoProfile", "-Command", `$p = Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort ${new URL(APP).port} | Select-Object -First 1).OwningProcess; "$($p.CPU) $($p.WorkingSet64)"`]).toString().trim().split(" ");
    return { cpu: Number(out[0]), mb: Math.round(Number(out[1]) / 1048576) };
  } catch { return { cpu: NaN, mb: NaN }; }
}
const dbCpu = () => {
  try { return parseFloat(execFileSync("docker", ["stats", "--no-stream", "--format", "{{.CPUPerc}}", env.DB_CONTAINER ?? "supabase_db_phonephotography"]).toString()); }
  catch { return NaN; }
};

const pct = (sorted, p) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
const report = [];
const deadlocks = async () => (await monitor`select deadlocks::int d from pg_stat_database where datname = current_database()`)[0].d;

for (const concurrency of STAGES) {
  const stats = {};
  const samples = [];
  const before = server();
  const deadBefore = await deadlocks();
  const end = Date.now() + SECONDS * 1000;
  let cpuSample = NaN;
  const sampler = (async () => {
    while (Date.now() < end) {
      const [c] = await monitor`select count(*)::int total, count(*) filter (where state = 'active')::int active,
        count(*) filter (where state = 'idle in transaction')::int idle_tx, count(*) filter (where wait_event_type = 'Lock')::int lock_waits
        from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`;
      samples.push(c);
      if (samples.length === 20) cpuSample = dbCpu();
      await new Promise((r) => setTimeout(r, 500));
    }
  })();
  const readers = Array.from({ length: concurrency }, async () => { while (Date.now() < end) await visit(stats); });
  // Ranking writers: a fifth of the readers, each pausing between writes.
  const writers = Array.from({ length: env.WRITERS === "0" ? 0 : Math.max(1, Math.round(concurrency / 5)) }, async () => { while (Date.now() < end) { await write(stats); await new Promise((r) => setTimeout(r, 500)); } });
  await Promise.all([...readers, ...writers, sampler]);
  const after = server();
  const max = (k) => Math.max(...samples.map((s) => s[k]));
  const rows = Object.entries(stats).map(([name, s]) => {
    const t = s.times.sort((a, b) => a - b);
    return { name, requests: t.length, perSecond: +(t.length / SECONDS).toFixed(1), p50: pct(t, 50), p95: pct(t, 95), p99: pct(t, 99), errors: s.errors };
  });
  const stage = {
    concurrency, seconds: SECONDS, rows,
    connections: { maxTotal: max("total"), maxActive: max("active"), maxIdleInTransaction: max("idle_tx"), maxLockWaits: max("lock_waits") },
    deadlocks: (await deadlocks()) - deadBefore,
    resources: { appCpuCores: +((after.cpu - before.cpu) / SECONDS).toFixed(2), appMemoryMb: after.mb, dbCpuPercentSample: cpuSample },
  };
  report.push(stage);
  console.log(`\n== ${concurrency} concurrent`);
  console.table(rows.map((r) => ({ ...r, errors: JSON.stringify(r.errors) })));
  console.log(stage.connections, "deadlocks", stage.deadlocks, stage.resources);
}

// The queue must end empty, and the stored order must equal a direct recompute.
await sql`select public.process_package_rank()`;
const order = async () => (await sql`select md5(string_agg(package_id::text || ':' || position, ',' order by package_id)) h from package_rank`)[0].h;
const [{ n: left }] = await sql`select count(*)::int n from app_private.rank_queue`;
const queued = await order();
await sql`select public.refresh_package_rank()`;
const consistency = { queueLeft: left, sameAsDirectRecompute: queued === (await order()) };
console.log("\nranking consistency", consistency);
if (env.OUT) writeFileSync(env.OUT, JSON.stringify({ report, consistency }, null, 1));
await sql.end();
await monitor.end();
