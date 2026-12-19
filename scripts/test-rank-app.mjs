// The 30-second ranking change (0059) through the real, running app (npm run build, then npx next start).
// Local database only. Briefly pauses the local pg_cron job and breaks the recompute function; both are restored at the end.
// Creates a temporary service, photographer, two customers and an admin, and removes them.
//   PW_DIR=<playwright-core> APP_URL=http://localhost:3100 SERVER_LOG=<server stdout file> node --env-file=.env.local scripts/test-rank-app.mjs
// Start the server with the fake storage and invalid R2 keys (see the memory note on upload tests).
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3100";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(API).hostname)) throw new Error("Local Supabase only.");
const sql = postgres(process.env.DATABASE_URL, { max: 4, prepare: false, onnotice: () => {} });
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : "  -> " + extra}`); if (!ok) failed++; };

const tag = Date.now().toString(36);
const password = `Rk-${randomBytes(18).toString("base64url")}`; // new for every run, never stored
const users = [];
const mkUser = async (role) => {
  const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email: `rk-${role}-${users.length}-${tag}@example.test`, password, email_confirm: true, app_metadata: { role } }) })).json();
  users.push(u);
  return u;
};
const fx = {};
let cronJob, cronSchedule, brokenFrom;

const queued = async () => (await sql`select count(*)::int n from app_private.rank_queue`)[0].n;
const lastRun = async () => (await sql`select extract(epoch from last_run_at)::float t from app_private.rank_state`)[0].t;
const orderHash = async () => (await sql`select md5(string_agg(package_id::text || ':' || position, ',' order by package_id)) h from package_rank`)[0].h;
const drained = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await queued()) === 0) return Date.now(); await sleep(250); } return null; };
const equalsDirect = async () => { await sql`select public.process_package_rank()`; const stored = await orderHash(); await sql`select public.refresh_package_rank()`; return stored === (await orderHash()); };
const html = async (path) => (await fetch(APP + path)).text();
// Package search lists each package with its price in rank order (a city listing shows photographers, not packages).
const LISTING = () => `/search?service=${fx.svc.slug}`;
// p1 costs 2,900; p2 costs 3,500 and later 2,500. Cheaper first, all else equal (one photographer, one category).
const at = (h, ...t) => Math.min(...t.map((x) => h.indexOf(x)).filter((i) => i >= 0), Infinity);
const first = (h) => { const a = at(h, "2,900"), b = at(h, "3,500", "2,500"); return a === Infinity && b === Infinity ? "none" : a < b ? "p1" : "p2"; };
const dbFirst = async () => { const [r] = await sql`select (select position from package_rank where package_id = ${fx.p1}) a, (select position from package_rank where package_id = ${fx.p2}) b`; return r.a < r.b ? "p1" : "p2"; };

let browser;
try {
  const admin = await mkUser("admin"), photUser = await mkUser("photographer"), custA = await mkUser("customer"), custB = await mkUser("customer");
  const [place] = await sql`select st.id state_id, st.slug state, c.id city_id, c.slug city from cities c join states st on st.id = c.state_id where c.is_active and st.is_active limit 1`;
  const [phone] = await sql`select m.id model_id from smartphone_models m join smartphone_brands b on b.id = m.brand_id where m.status = 'active' and b.status = 'active' limit 1`;
  fx.state = place.state; fx.city = place.city;
  [fx.svc] = await sql`insert into services (name, slug) values (${"RK Svc " + tag}, ${"rk-svc-" + tag}) returning id, slug`;
  [fx.ph] = await sql`insert into photographers (user_id, business_name, slug, status, email, phone, state_id, city_id, onboarding_completed)
    values (${photUser.id}, ${"RK Studio " + tag}, ${"rk-studio-" + tag}, 'approved', ${"rk-ph-" + tag + "@example.test"}, ${"+919" + String(Date.now()).slice(-9)}, ${place.state_id}, ${place.city_id}, true) returning id, slug`;
  await sql`insert into photographer_services (photographer_id, service_id) values (${fx.ph.id}, ${fx.svc.id})`;
  await sql`insert into photographer_phones (photographer_id, model_id) values (${fx.ph.id}, ${phone.model_id})`;
  const pkg = async (level, offer) => {
    const [r] = await sql`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price, inclusions, status)
      values (${fx.ph.id}, ${fx.svc.id}, ${level}, ${level}, ${offer}, ${offer + 2000}, ${offer}, 'x', 'draft') returning id`;
    await sql`insert into package_images (package_id, image_url) values (${r.id}, 'https://example.invalid/rk.webp')`;
    await sql`update packages set status = 'published' where id = ${r.id}`;
    return r.id;
  };
  fx.p1 = await pkg("basic", 3100);
  fx.p2 = await pkg("standard", 3500);
  const [job] = await sql`select jobid, schedule from cron.job where jobname = 'process-package-rank'`;
  check("precondition: the 30 s database job is active", job?.schedule === "30 seconds", JSON.stringify(job));
  cronJob = job.jobid; cronSchedule = job.schedule;
  const pause = () => sql`select cron.alter_job(${cronJob}, schedule => '0 0 1 1 *')`;
  const resume = () => sql`select cron.alter_job(${cronJob}, schedule => ${cronSchedule})`;
  const due = () => sql`update app_private.rank_state set last_run_at = 'epoch'`;

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const ctx = (n) => browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.8.${parseInt(tag, 36) % 250}.${n}` } });
  const login = async (c, u, portal) => (await c.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email: u.email, password, portal } })).ok();
  const logStart = process.env.SERVER_LOG ? readFileSync(process.env.SERVER_LOG, "utf8").length : 0;

  // ================= A. price change through the photographer panel (database job paused: only the app can recompute) =================
  await pause();
  await sql`select public.process_package_rank()`; await due(); await sql`select public.process_package_rank()`;
  await sql`update photographers set category = category where id = ${fx.ph.id}`; // nothing queued by this
  const phCtx = await ctx(1);
  check("photographer logs in", await login(phCtx, photUser, "photographer"));
  const before = await html(`/phone-photographers/p/${fx.ph.slug}`);
  check("profile page is cached with both prices before the change", before.includes("3,100") && before.includes("3,500"));
  await due();
  const runBefore = await lastRun();
  const page = await phCtx.newPage();
  await page.goto(APP + "/photographer/services", { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  await page.locator("div.overflow-hidden.border.border-line").filter({ has: page.getByText("Basic", { exact: true }) }).first().locator("button:text-is('Edit')").click();
  const form = page.locator("dialog[open] form").filter({ has: page.locator("input[name=basePrice]") }).first();
  await form.locator("input[name=basePrice]").fill("5000");
  await form.locator("input[name=offerPrice]").fill("2900");
  await form.locator("input[name=reelsCount]").fill("1");
  await form.locator("input[name=editedPhotosCount]").fill("20");
  await form.locator("input[name=deliveryDays]").fill("5");
  await form.locator("button[type=submit]").first().click();
  for (let i = 0; i < 40 && (await sql`select offer_price from packages where id = ${fx.p1}`)[0].offer_price !== "2900.00"; i++) await sleep(250);
  const [saved] = await sql`select offer_price, status from packages where id = ${fx.p1}`;
  check("price change saved through the app (offer 2,900, sent back to review)", saved.offer_price === "2900.00" && saved.status === "pending_review", JSON.stringify(saved));
  check("app triggered the recalculation: queue empty and interval clock advanced", (await drained(8000)) !== null && (await lastRun()) > runBefore);
  const afterPrice = await html(`/phone-photographers/p/${fx.ph.slug}`);
  check("cache invalidated at once: the cached profile no longer shows the old price", !afterPrice.includes("3,100"));
  check("ranks equal a direct recalculation after the price change", await equalsDirect());
  await sql`update packages set status = 'published' where id = ${fx.p1}`; // the admin's approval
  await due(); await sql`select public.process_package_rank()`;

  // ================= B. review submission inside the 30 s interval (job paused: the app must wait and retry itself) =================
  const aCtx = await ctx(2);
  check("customer A logs in", await login(aCtx, custA, "customer"));
  const submitReview = async (c, stars, beforeClick = async () => {}) => {
    const p = await c.newPage();
    await p.goto(APP + `/phone-photographers/p/${fx.ph.slug}?service=${fx.svc.slug}`, { waitUntil: "load" });
    await p.getByRole("button", { name: "Write a review" }).click();
    const dlg = p.getByRole("dialog", { name: "Write a review" });
    const labels = await dlg.locator("select[name=packageId] option").allTextContents(); // direct database edits do not refresh the cached profile, so the list may hold one package
    await dlg.locator("select[name=packageId]").selectOption({ index: labels.findIndex((l) => /standard/i.test(l)) });
    await dlg.locator("label", { hasText: `${stars} star` }).first().click();
    await beforeClick();
    await dlg.getByRole("button", { name: "Submit review" }).click();
    await dlg.getByRole("status").waitFor({ timeout: 15_000 });
    return Date.now();
  };
  await due(); await sql`select public.process_package_rank()`; // the interval clock now starts from this run
  // The interval clock starts at the click, so the app has to wait out about 30 s.
  const t0 = await submitReview(aCtx, 5, () => sql`update app_private.rank_state set last_run_at = clock_timestamp()`);
  const q0 = await queued();
  const [{ n: reviewRows }] = await sql`select count(*)::int n from service_reviews where photographer_id = ${fx.ph.id}`;
  check("review saved and queued for ranking", reviewRows === 1);
  check("inside the interval: the recalculation is held back, not lost", q0 >= 1, `queue ${q0}`);
  const doneAt = await drained(45_000);
  check("app retried by itself and drained the queue within 40 s (database job paused)", doneAt !== null && doneAt - t0 <= 40_000, `${doneAt ? doneAt - t0 : "never"} ms`);
  check("ranks equal a direct recalculation after the review", await equalsDirect());
  const profile1 = (await html(`/phone-photographers/p/${fx.ph.slug}?service=${fx.svc.slug}`)).replaceAll("<!-- -->", ""); // React splits text with comment markers
  check("cache invalidated by the review: the cached profile shows it", /\(1 review\)/.test(profile1), profile1.match(/\(\d+ reviews?\)/)?.[0] ?? "no review count");

  // ================= C. failed recalculation with concurrent writes (database job active again) =================
  await resume();
  await sql`delete from service_reviews where photographer_id = ${fx.ph.id}`;
  await due(); await sql`select public.process_package_rank()`;
  const baseline = await html(LISTING());
  check("baseline listing is cached with the lower price first", first(baseline) === "p1", first(baseline));
  [{ def: brokenFrom }] = await sql`select pg_get_functiondef('public.refresh_package_rank()'::regprocedure) def`;
  await sql.unsafe("create or replace function public.refresh_package_rank() returns void language plpgsql as $$ begin raise exception 'injected failure'; end $$");
  const bCtx = await ctx(3);
  check("customer B logs in", await login(bCtx, custB, "customer"));
  // Make a run allowed, so the app's own attempt is the one that fails.
  const t1 = await submitReview(bCtx, 5, due);
  // concurrent writes while recalculation is broken (fixture rows only)
  const writers = Array.from({ length: 6 }, async (_, w) => {
    for (let i = 0; i < 6; i++) {
      if (i % 2) await sql`update packages set offer_price = ${3500 + (w + i) % 2} where id = ${fx.p2}`.catch(() => {});
      else await sql`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (gen_random_uuid(), ${fx.ph.id}, ${fx.svc.id}, ${fx.p2}, 5, 'approved')`;
      await sleep(300);
    }
  });
  await Promise.all(writers);
  await sql`update packages set offer_price = 2500 where id = ${fx.p2}`; // the change the ranking must pick up: p2 is now the cheaper package
  await sleep(8000);
  check("while broken: changes are kept in the queue, none lost", (await queued()) > 0);
  const stale = await html(LISTING());
  if (first(stale) === "none") console.log("NOTE  listing sample:", stale.length, "bytes, 2,900:", stale.includes("2,900"), "12,345:", stale.includes("12,345"));
  check("while broken: the listing still shows the old order (nothing recalculated)", first(stale) === "p1", first(stale));
  await sql.unsafe(brokenFrom);
  brokenFrom = null;
  console.log("-- recalculation restored");
  const recovered = await drained(75_000);
  check("automatic recovery: the database job drained the queue after the function was restored", recovered !== null, "queue still full");
  check("recovery: ranks equal a direct recalculation, every concurrent write included", await equalsDirect());
  const [{ n: reviewsKept }] = await sql`select count(*)::int n from service_reviews where photographer_id = ${fx.ph.id}`;
  check("no review lost (1 from the app + 18 concurrent inserts)", reviewsKept === 19, String(reviewsKept));
  check("recovery: the database now ranks the cheaper package first", (await dbFirst()) === "p2", await dbFirst());
  // The app waits 65 s after a failed run, then expires the pages again, so the listing shows the new order.
  let order = "p1";
  for (let i = 0; i < 40 && order !== "p2" && Date.now() - t1 < 100_000; i++) { await sleep(2500); order = first(await html(LISTING())); }
  const shownAfter = (Date.now() - t1) / 1000;
  check("application retry: the cached search page shows the new order after the app's second cache expiry (about 65 s)", order === "p2" && shownAfter >= 60, `${order} after ${shownAfter.toFixed(0)} s`);
  if (process.env.SERVER_LOG) {
    const log = readFileSync(process.env.SERVER_LOG, "utf8").slice(logStart);
    check("server logged the failed run (rank processing failed)", /rank processing failed/.test(log));
  }
} catch (e) {
  console.error(e);
  failed++;
} finally {
  if (brokenFrom) await sql.unsafe(brokenFrom).catch((e) => console.error("RESTORE FAILED", e.message));
  if (cronJob) await sql`select cron.alter_job(${cronJob}, schedule => ${cronSchedule})`.catch((e) => console.error("CRON RESTORE FAILED", e.message));
  await browser?.close();
  try {
    await sql`delete from service_reviews where photographer_id = ${fx.ph?.id ?? "00000000-0000-0000-0000-000000000000"}`;
    const adminId = users.find((u) => u?.app_metadata?.role === "admin")?.id;
    if (fx.ph && adminId) await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: adminId, role: "authenticated" })}, true)`;
      await tx`delete from photographers where id = ${fx.ph.id}`;
    });
    if (fx.svc) await sql`delete from services where id = ${fx.svc.id}`;
    await sql`select public.process_package_rank()`;
  } catch (e) { console.error("cleanup failed", e.message); failed++; }
  for (const u of users) if (u?.id) await fetch(`${API}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: hdr });
  const [j] = await sql`select schedule from cron.job where jobname = 'process-package-rank'`;
  console.log(`database job schedule restored: ${j?.schedule}`);
  await sql.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll application-level ranking checks passed");
process.exit(failed ? 1 : 0);
