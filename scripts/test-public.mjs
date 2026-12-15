// Phase 6 public-website tests against the REAL database (as the `anon` role + RLS) and a production build.
// Inserts committed fixtures (all named "zzt-<tag>"), starts `next start` (or reuses a server already on TEST_PORT),
// refreshes the cached public pages the way production does (an admin action in the real admin UI calls updateTag),
// checks pages over HTTP and in headless Chrome (responsive), then deletes every fixture row and the temporary admin.
// Run `npm run build` first.
//   PW_DIR=<dir>/node_modules/playwright-core CHROME_PATH=<chrome.exe> node scripts/test-public.mjs
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const PORT = process.env.TEST_PORT ?? "3107";
const APP = `http://localhost:${PORT}`;
const T = `zzt${Date.now().toString(36)}`;
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + extra}`); if (!ok) failed++; };
const get = async (path) => { const r = await fetch(APP + path, { redirect: "manual" }); return { status: r.status, html: await r.text() }; };
const has = (html, s) => html.includes(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
if (!process.env.PW_DIR) { console.error("PW_DIR (a playwright-core install) is required: the cache refresh and browser checks use Chrome."); process.exit(1); }
const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR);
// Not-found streams after the shell (status stays 200, Next adds <meta robots noindex>); the visible 404 UI is asserted in the browser section.
const isNF = (html) => /name="robots" content="noindex"/.test(html);
const img = (n) => `https://img.test/${T}/${n}.webp`;

// ---------------------------------------------------------------- fixtures
const ids = {};
async function seed() {
  const [s1] = await sql`insert into states (name, slug, is_active) values (${"ZZT State " + T}, ${T + "-state"}, true) returning id`;
  const [s2] = await sql`insert into states (name, slug, is_active) values (${"ZZT Off State " + T}, ${T + "-offstate"}, false) returning id`;
  const [c1] = await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZT City " + T}, ${T + "-city"}, true) returning id`;
  const [c2] = await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZT Off City " + T}, ${T + "-offcity"}, false) returning id`;
  const [c3] = await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZT Empty City " + T}, ${T + "-emptycity"}, true) returning id`;
  const [v1] = await sql`insert into services (name, slug, description, status) values (${"ZZT Wedding " + T}, ${T + "-wedding"}, 'Wedding stories on a phone.', 'active') returning id`;
  const [v2] = await sql`insert into services (name, slug, status) values (${"ZZT Birthday " + T}, ${T + "-birthday"}, 'active') returning id`;
  const [v3] = await sql`insert into services (name, slug, status) values (${"ZZT Hidden " + T}, ${T + "-hidden"}, 'inactive') returning id`;
  const [b] = await sql`insert into smartphone_brands (name, slug, status) values (${"ZZT Brand " + T}, ${T + "-brand"}, 'active') returning id`;
  const [m1] = await sql`insert into smartphone_models (brand_id, name, slug, status) values (${b.id}, ${"ZZT Phone " + T}, ${T + "-phone"}, 'active') returning id`;
  const [m2] = await sql`insert into smartphone_models (brand_id, name, slug, status) values (${b.id}, ${"ZZT Old Phone " + T}, ${T + "-oldphone"}, 'inactive') returning id`;
  const [s3] = await sql`insert into states (name, slug, is_active) values (${"ZZT Bulk State " + T}, ${T + "-bulkstate"}, true) returning id`;
  const [c4] = await sql`insert into cities (state_id, name, slug, is_active) values (${s3.id}, ${"ZZT Bulk City " + T}, ${T + "-bulkcity"}, true) returning id`;
  Object.assign(ids, { s3: s3.id, c4: c4.id, s1: s1.id, s2: s2.id, c1: c1.id, c2: c2.id, c3: c3.id, v1: v1.id, v2: v2.id, v3: v3.id, b: b.id, m1: m1.id, m2: m2.id });

  let numbers = 0;
  const nextNumber = () => `+91 9${String(Date.now() % 1e6).padStart(6, "0")}${String(++numbers).padStart(3, "0")}`;
  const photographer = async (key, status, cityId, stateId = s1.id) => {
    const [p] = await sql`insert into photographers (user_id, business_name, slug, status, about, phone, whatsapp, instagram_url, banner_url, profile_photo_url, logo_url, state_id, city_id)
      values (${randomUUID()}, ${`ZZT ${key} ${T}`}, ${`${T}-${key.toLowerCase()}`}, ${status}, ${`About ${key} ${T}`}, ${key === "A" ? "9876543210" : nextNumber()}, ${key === "A" ? "+91 98765 43211" : nextNumber()}, 'https://instagram.com/zzt', ${img(key + "-banner")}, ${img(key + "-dp")}, ${img(key + "-logo")}, ${stateId}, ${cityId}) returning id, slug`;
    ids[key] = p.id; ids[key + "Slug"] = p.slug;
    return p;
  };
  const pkg = async (ph, svc, level, base, offer, status, name) => {
    const [p] = await sql`insert into packages (photographer_id, service_id, level, name, base_price, offer_price, status, short_description, inclusions, detailed_description)
      values (${ph.id}, ${svc}, ${level}, ${name}, ${base}, ${offer}, 'draft', ${`Short ${name}`}, ${`Incl one ${name}\nIncl two ${name}`}, ${`Detail ${name}`}) returning id`;
    // One banner image per package (the panel allows exactly one; publishing requires it).
    await sql`insert into package_images (package_id, image_url, alt_text, sort_order) values (${p.id}, ${img(`${name.replace(/\W/g, "")}-0`)}, ${`alt ${name} 0`}, 0)`;
    if (status !== "draft") await sql`update packages set status = ${status} where id = ${p.id}`;
    return p;
  };
  const A = await photographer("A", "approved", c1.id);
  const B = await photographer("B", "pending", c1.id);
  const C = await photographer("C", "rejected", c1.id);
  const D = await photographer("D", "approved", c2.id); // approved but in an inactive city
  const E = await photographer("E", "approved", c1.id); // approved, no published packages
  for (const ph of [A, B, C, D, E]) for (const v of [v1, v2]) await sql`insert into photographer_services (photographer_id, service_id) values (${ph.id}, ${v.id})`;
  await sql`insert into photographer_services (photographer_id, service_id) values (${A.id}, ${v3.id})`;
  await sql`insert into photographer_phones (photographer_id, model_id) values (${A.id}, ${m1.id}), (${A.id}, ${m2.id})`;

  await pkg(A, v1.id, "basic", 6000, 4500, "published", `ZZTBasic${T}`); // discounted
  await pkg(A, v1.id, "standard", 12000, 12000, "published", `ZZTStandard${T}`); // no discount
  await pkg(A, v1.id, "premium", 40000, 30000, "draft", `ZZTPremiumDraft${T}`); // draft: hidden
  await pkg(A, v2.id, "basic", 3000, 2500, "published", `ZZTBirthdayBasic${T}`);
  await pkg(A, v3.id, "basic", 3000, 2500, "published", `ZZTHiddenSvc${T}`); // inactive service: hidden
  await pkg(B, v1.id, "basic", 2500, 1999, "published", `ZZTPending${T}`); // pending photographer: hidden
  await pkg(C, v1.id, "basic", 2500, 1999, "published", `ZZTRejected${T}`);
  await pkg(D, v1.id, "basic", 2500, 1999, "published", `ZZTOffCity${T}`); // inactive city: hidden from listings
  await pkg(E, v1.id, "premium", 50000, 50000, "pending_review", `ZZTReview${T}`); // not published: hidden

  const seg = async (ph, name, slug) => (await sql`insert into portfolio_segments (photographer_id, name, slug) values (${ph.id}, ${name}, ${slug}) returning id`)[0].id;
  const segSvc = await seg(A, `ZZT Wedding Seg ${T}`, `${T}-wedding`);
  const segGen = await seg(A, `ZZT General ${T}`, `${T}-general`);
  const segB = await seg(B, "B seg", `${T}-bseg`);
  const segBd = await seg(A, `ZZT Birthday Seg ${T}`, `${T}-birthday`);
  for (let i = 0; i < 10; i++) await sql`insert into portfolio_images (segment_id, image_url, alt_text, status) values (${segBd}, ${img("bday-" + i)}, ${"alt bday " + i}, 'approved')`;
  // Videos belong to the service portfolio (0037), not to packages.
  const yt = (id) => "https://www.youtube.com/watch?v=" + id;
  await sql`update portfolio_segments set video_urls = ${[yt("aaaaaaaaaA1"), yt("bbbbbbbbbB2")]} where id = ${segSvc}`;
  await sql`update portfolio_segments set video_urls = ${[yt("cccccccccC3")]} where id = ${segBd}`;
  await sql`update portfolio_segments set video_urls = ${[yt("dddddddddD4")]} where id = ${segB}`; // pending photographer: never public
  const pimg = (s, n, status) => sql`insert into portfolio_images (segment_id, image_url, alt_text, status) values (${s}, ${img(n)}, ${"alt " + n}, ${status})`;
  await pimg(segSvc, "svc-approved", "approved"); await pimg(segSvc, "svc-pending", "pending_review"); await pimg(segSvc, "svc-rejected", "rejected"); await pimg(segSvc, "svc-inactive", "inactive");
  await pimg(segGen, "gen-approved", "approved"); await pimg(segGen, "gen-pending", "pending_review");
  await pimg(segB, "b-approved", "approved"); // photographer B is pending: hidden

  await sql`insert into homepage_banners (image_url, heading, description, sort_order, is_active) values (${img("banner")}, ${"ZZT Banner Heading " + T}, 'ZZT banner text', -1000, true)`;
  await sql`insert into homepage_banners (image_url, heading, sort_order, is_active) values (${img("banner-off")}, ${"ZZT Inactive Banner " + T}, -2000, false)`;
  await sql`insert into homepage_featured_items (photographer_id, sort_order, is_active) values (${A.id}, -1000, true)`;
  await sql`insert into homepage_featured_items (photographer_id, sort_order, is_active) values (${E.id}, -999, false)`;

  // 13 extra published packages (service v2) so a second page exists.
  for (let i = 0; i < 13; i++) {
    const ph = await photographer(`P${i}`, "approved", c4.id, s3.id);
    await sql`insert into photographer_services (photographer_id, service_id) values (${ph.id}, ${v2.id})`;
    await pkg(ph, v2.id, "standard", 20000 + i, 20000 + i, "published", `ZZTBulk${i}${T}`);
  }
}

// `--purge` removes leftovers of any earlier run (every fixture slug starts with "zzt").
const PREFIX = process.argv.includes("--purge") ? "zzt" : T;
async function cleanup() {
  const ph = await sql`select id from photographers where slug like ${PREFIX + "%-%"}`;
  const [admin] = await sql`select id from auth.users where raw_app_meta_data->>'role' = 'admin' limit 1`;
  for (const p of ph) {
    await sql.begin(async (tx) => {
      // The delete guard triggers only allow the owner or an admin: act as an admin.
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: admin.id, role: "authenticated" })}, true)`;
      await tx`delete from homepage_featured_items where photographer_id = ${p.id}`;
      await tx`delete from photographers where id = ${p.id}`; // cascades packages, images, segments, phones, services
    });
  }
  await sql`delete from homepage_banners where image_url like ${`https://img.test/${PREFIX}%`}`;
  await sql`delete from services where slug like ${PREFIX + "%"}`;
  await sql`delete from smartphone_brands where slug like ${PREFIX + "%"}`; // cascades models
  await sql`delete from states where slug like ${PREFIX + "%"}`; // cascades cities
  // Fixtures were deleted with SQL: refresh the cached public pages again (admin action -> updateTag), so later runs and
  // suites never see links to the deleted fixture pages.
  if (ids.adminPw) await adminAction(async (page) => {
    for (const active of ["0", "1"]) { // hide the FAQ section, then show it again: net no change, two updateTags
      await page.goto(APP + "/admin/homepage", { waitUntil: "load" });
      await page.waitForTimeout(1500);
      await page.locator(`form:has(input[name=key][value="faq"]):has(input[name=active][value="${active}"]) button`).click();
      for (let i = 0; i < 40; i++) { await sleep(250); const [r] = await sql`select is_active from homepage_sections where key = 'faq'`; if ((r?.is_active ?? true) === (active === "1")) break; }
    }
  });
  // Prerendered pages are served stale-while-revalidate: after the tag is expired, the first request still gets the old
  // copy and triggers the regeneration. Make those first requests here, so the next suite sees the fresh pages.
  if (ids.adminPw) {
    for (let round = 0; round < 2; round++) {
      for (const p of ["/", "/services", "/phone-photographers", "/locations", "/search", "/blog", "/about-us", "/contact-us", "/earn", "/privacy-policy", "/terms-and-conditions"]) await fetch(APP + p).then((r) => r.text(), () => "");
      await sleep(3000);
    }
  }
  const admins = await sql`select id from auth.users where email like ${PREFIX + "%-admin@example.test"}`;
  for (const a of admins) await fetch(`${API}/auth/v1/admin/users/${a.id}`, { method: "DELETE", headers: hdr });
}

/**
 * Public pages are prerendered and cached ("use cache", 1 h); rows inserted with SQL never reach them by themselves.
 * In production, content reaches them through an admin action, which calls updateTag. Do exactly that through the real
 * admin UI: switch the fixture service on for the homepage (a temporary admin account, removed in cleanup()).
 */
/** Runs `fn(page)` in Chrome, signed in as this run's temporary admin (created on first use, removed in cleanup()). */
async function adminAction(fn) {
  const email = `${T}-admin@example.test`;
  if (!ids.adminPw) {
    ids.adminPw = `Zzt-${T}-Pw1`;
    const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email, password: ids.adminPw, email_confirm: true, app_metadata: { role: "admin" } }) })).json();
    ids.adminUser = u.id;
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.77.0.1" } });
    const login = await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email, password: ids.adminPw, portal: "admin" } });
    if (!login.ok()) throw new Error("temporary admin login failed: " + login.status());
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await fn(page);
    await sleep(1000);
  } finally {
    await browser.close();
  }
}

async function refreshPublicCache() {
  await adminAction(async (page) => {
    await page.goto(APP + "/admin/homepage", { waitUntil: "load" });
    await page.waitForTimeout(1500); // hydration
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
    await page.locator(`form:has(input[name=id][value="${ids.v1}"]):has(input[name=show][value="1"]) button`).click();
    let on = false;
    for (let i = 0; i < 60 && !on; i++) { await sleep(250); on = (await sql`select show_on_home from services where id = ${ids.v1}`)[0].show_on_home; }
    check("cache refresh: admin switches the fixture service on for the homepage (updateTag)", on);
  });
}

// ---------------------------------------------------------------- tests
const order =(html, parts) => { let at = -1; for (const p of parts) { const i = html.indexOf(p, at + 1); if (i < 0) return `missing "${p}"`; at = i; } return null; };
const cards = (html) => [...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*class="[^"]*after:absolute[^"]*"/g)].map((m) => m[1]);
const hrefOfCards = (html) => [...html.matchAll(/<a[^>]*class="[^"]*after:absolute[^"]*"[^>]*href="([^"]+)"|<a[^>]*href="([^"]+)"[^>]*class="[^"]*after:absolute[^"]*"/g)].map((m) => m[1] ?? m[2]);

async function dbVisibility() {
  const as = async (fn) => { try { return await sql.begin(async (tx) => { await tx`set local role anon`; return fn(tx); }); } catch (e) { return e; } };
  const rows = await as((tx) => tx`select business_name from photographers where slug like ${T + "-%"} and status <> 'approved'`);
  check("DB anon: pending/rejected photographers invisible", rows.length === 0, JSON.stringify(rows));
  const pk = await as((tx) => tx`select name from packages where name like ${"ZZT%" + T}`);
  const names = pk.map((p) => p.name);
  check("DB anon: only published packages of approved photographers", names.includes(`ZZTBasic${T}`) && !names.some((n) => /Draft|Pending|Rejected|Review/.test(n)), names.join());
  const im = await as((tx) => tx`select image_url from portfolio_images where image_url like ${`https://img.test/${T}/%`}`);
  const urls = im.map((i) => i.image_url.split("/").pop());
  check("DB anon: only approved portfolio images of approved photographers", urls.filter((u) => !u.startsWith("bday-")).sort().join() === "gen-approved.webp,svc-approved.webp", urls.join());
  const wr = await as((tx) => tx`update packages set offer_price = 1`);
  check("DB anon: cannot write", wr instanceof Error);
  const pe = await as((tx) => tx`select id from photographers limit 1`);
  check("DB anon: cannot read auth.users", (await as((tx) => tx`select id from auth.users limit 1`)) instanceof Error);
  void pe;
}

let hiddenSections = new Set();
/** HTML of the page as rendered in Chrome after `ready()` holds in the page (streamed boundaries applied). */
async function renderedHtml(path, ready) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(APP + path, { waitUntil: "load" });
    await page.waitForFunction(ready, null, { timeout: 15000 }).catch(() => {});
    return await page.content();
  } finally {
    await browser.close();
  }
}

async function httpTests() {
  hiddenSections = new Set((await sql`select key from homepage_sections where not is_active`).map((r) => r.key));
  // ---- homepage
  // Current layout: banner, filters, location logos, one "<Service> Packages" section per service the admin shows on the
  // homepage (up to 4 cards: Basic, 2 Standard, Premium, each from a different photographer), Featured Photographers,
  // Browse States, Become a Photographer, Browse Services, FAQs.
  const home = (await get("/")).html;
  const section = (html, name) => new RegExp(`>${name}(<!-- -->)? Packages</h2>`).test(html);
  check("home: shows the active banner heading from the DB", has(home, `ZZT Banner Heading ${T}`) && has(home, "ZZT banner text"));
  check("home: inactive banner not shown", !has(home, `ZZT Inactive Banner ${T}`));
  check("home: banner image from DB", has(home, encodeURIComponent(img("banner"))) || has(home, img("banner")));
  check("home: section for the service the admin switched on, none for the others", section(home, `ZZT Wedding ${T}`) && !section(home, `ZZT Birthday ${T}`) && !section(home, `ZZT Hidden ${T}`));
  // Seeded data can crowd the unfiltered page, so card assertions use the homepage filtered to this run's service.
  // A filtered homepage streams its packages in place of the prerendered unfiltered ones, so the raw HTML holds both;
  // read what the visitor actually sees: the rendered DOM once the stream has been applied.
  const homeF = await renderedHtml(`/?service=${T}-wedding`, () => document.querySelectorAll("h2").length > 0 && [...document.querySelectorAll("h2")].filter((h) => h.textContent.endsWith(" Packages")).length === 1);
  check("home ?service=: only that service's section", section(homeF, `ZZT Wedding ${T}`) && (homeF.match(/ Packages<\/h2>/g) ?? []).length === 1);
  check("home ?service=: approved photographer's package shown", has(homeF, `ZZT A ${T}`) && has(homeF, `ZZTBasic${T}`));
  check("home ?service=: pending/rejected/inactive-city/unpublished packages hidden", !["ZZTPending", "ZZTRejected", "ZZTOffCity", "ZZTReview", "ZZTPremiumDraft"].some((n) => has(homeF, n)));
  // Package cards link with ?service=; Featured Photographers cards (also on this page) link to the plain profile.
  const aCards = hrefOfCards(homeF).filter((h) => h.startsWith(`/phone-photographers/p/${ids.ASlug}?service=`));
  check("home ?service=: one card per photographer (A's Standard is not repeated next to its Basic)", aCards.length === 1 && !has(homeF, `ZZTStandard${T}`), aCards.join());
  check("home: Featured Photographers shows the active featured photographer, not the inactive one", has(home, "Featured Photographers") && has(home, `ZZT A ${T}`) && !has(home, `ZZT E ${T}`));
  check("home: pending/rejected/inactive-city photographers hidden", ![`ZZT B ${T}`, `ZZT C ${T}`, `ZZT D ${T}`].some((n) => has(home, n)));
  // Sections the admin switched off (Homepage > sections) are not rendered at all.
  const statesOn = !hiddenSections.has("states"), servicesOn = !hiddenSections.has("services");
  check(`home: Browse States ${statesOn ? "lists active states with photographers" : "hidden (switched off by admin)"}`, statesOn ? has(home, ">Browse States</h2>") && has(home, `>ZZT State ${T}<`) && !has(home, `>ZZT Off State ${T}<`) : !has(home, ">Browse States</h2>"));
  check(`home: Browse Services ${servicesOn ? "lists services with published packages" : "hidden (switched off by admin)"}`, servicesOn ? has(home, ">Browse Services</h2>") && has(home, `ZZT Wedding ${T}`) && !has(home, `ZZT Hidden ${T}`) : !has(home, ">Browse Services</h2>"));
  check("home: no mock content", !has(home, "picsum.photos") && !has(home, "Sagar Neel") && !has(home, "dstudios.in"));
  const bad = hrefOfCards(home).filter((h) => !/^\/phone-photographers\/p\/[^/?]+(\?service=[^/]+)?$/.test(h));
  check("home: every card link opens a photographer page", bad.length === 0, bad.join());
  const pkgLinks = hrefOfCards(homeF).filter((h) => h.includes("?service="));
  check("home: package cards link to the photographer page with ?service=", pkgLinks.includes(`/phone-photographers/p/${ids.ASlug}?service=${T}-wedding`), pkgLinks.join());
  check("home: no per-package detail routes", !/href="\/(packages|package)\//.test(home));
  check("price: discounted package shows offer + struck base + % off", /₹4,500/.test(homeF) && /<s[^>]*>₹6,000<\/s>/.test(homeF) && /25(<!-- -->)?% off/.test(homeF));
  const svcPage = (await get(`/services/${T}-wedding`)).html;
  check("price: no strikethrough when base == offer", !/<s[^>]*>₹12,000<\/s>/.test(svcPage) && has(svcPage, "₹12,000"));

  // ---- search
  const S = async (qs) => (await get(`/search${qs}`)).html;
  const base = `service=${T}-wedding`;
  let h = await S(`?${base}`);
  check("search: service filter lists published packages of approved photographers only", has(h, `ZZT A ${T}`) && !has(h, `ZZT B ${T}`) && !has(h, `ZZT C ${T}`) && !has(h, `ZZT D ${T}`) && !has(h, `ZZT E ${T}`) && !has(h, "ZZTReview"));
  check("search: filter form order Photography service > State > City > Smartphone > Price", order(h, ["Photography service", ">State<", ">City<", "Smartphone brand / model", "Price range"]) === null);
  check("search: filters pre-filled from URL", /<option value="[^"]*wedding"[^>]*selected|selected=""[^>]*value="[^"]*wedding"/.test(h) || has(h, `${T}-wedding`));
  h = await S(`?${base}&price=0-5000`);
  check("search: price filter uses offer_price (4,500 <= 5,000 although base is 6,000)", has(h, `ZZT A ${T}`) && has(h, "₹4,500") && !has(h, "₹12,000"));
  h = await S(`?${base}&price=5000-15000`);
  check("search: price filter uses offer_price (base 6,000 does NOT match 5,000-15,000, offer 12,000 does)", has(h, "₹12,000") && !has(h, "₹4,500"));
  h = await S(`?${base}&price=15000-30000`);
  check("search: price range with no match -> empty state", has(h, "No packages match these filters"));
  h = await S(`?${base}&level=standard`);
  check("search: level filter", has(h, "₹12,000") && !has(h, "₹4,500"));
  h = await S(`?state=${T}-state&city=${T}-city&${base}`);
  check("search: state + city + service combination", has(h, `ZZT A ${T}`));
  h = await S(`?state=${T}-state&city=${T}-offcity&${base}`);
  check("search: inactive city yields nothing", has(h, "No packages match"));
  h = await S(`?state=${T}-offstate`);
  check("search: inactive state yields nothing", has(h, "No packages match") || !has(h, "ZZT A"));
  h = await S(`?${base}&phone=${ids.m1}`);
  check("search: smartphone model filter", has(h, `ZZT A ${T}`));
  h = await S(`?${base}&phone=${ids.m2}`);
  check("search: inactive smartphone model matches nothing", has(h, "No packages match"));
  h = await S(`?${base}&phone=b:${T}-brand`);
  check("search: smartphone brand filter", has(h, `ZZT A ${T}`));
  h = await S(`?${base}&phone=not-a-uuid`);
  check("search: invalid phone value -> empty, no crash", has(h, "No packages match"));
  h = await S(`?${base}&price=bogus&level=bogus&page=-5`);
  check("search: invalid price/level/page ignored, no crash", has(h, `ZZT A ${T}`));
  h = await S(`?q=${encodeURIComponent("%")}&${base}`);
  check("search: LIKE wildcards in q are escaped", has(h, "No packages match"));
  h = await S(`?q=ZZT%20A%20${T}`);
  check("search: text query matches photographer name", has(h, `ZZT A ${T}`));
  const p1 = await S(`?service=${T}-birthday`);
  const p2 = await S(`?service=${T}-birthday&page=2`);
  check("search: pagination (12 per page, 14 birthday-service packages incl. A)", has(p1, 'aria-label="Pagination"') && hrefOfCards(p1).length === 12 && hrefOfCards(p2).length === 2, `${hrefOfCards(p1).length}/${hrefOfCards(p2).length}`);

  // ---- listings
  const L = async (path) => get(`/phone-photographers${path}`);
  const st = `/${T}-state`;
  let r = await L("");
  const all = r.html + (await L("?page=2")).html; // 15 approved photographers => 2 pages
  check("photographers: lists approved photographers with an active location only", has(all, `ZZT A ${T}`) && has(all, `ZZT E ${T}`) && !has(all, `ZZT B ${T}`) && !has(all, `ZZT C ${T}`) && !has(all, `ZZT D ${T}`) && has(r.html, 'aria-label="Pagination"'));
  r = await L(st);
  check("state page: photographers of the state + city links", r.status === 200 && has(r.html, `ZZT A ${T}`) && has(r.html, `ZZT City ${T}`) && !has(r.html, `ZZT B ${T}`) && !has(r.html, `ZZT Off City ${T}`));
  r = await L(`${st}/${T}-city`);
  check("city page", r.status === 200 && has(r.html, `ZZT A ${T}`) && !has(r.html, `ZZT D ${T}`));
  r = await L(`${st}/${T}-wedding`);
  check("state + service page", r.status === 200 && has(r.html, `ZZT A ${T}`) && !has(r.html, `ZZT E ${T}`), "E has no published wedding package");
  r = await L(`${st}/${T}-city/${T}-wedding`);
  check("state + city + service page", r.status === 200 && has(r.html, `ZZT A ${T}`) && !has(r.html, `ZZT E ${T}`));
  r = await L(`${st}/${T}-emptycity`);
  check("empty city -> empty state, not an error", has(r.html, "No photographers found here yet") && !isNF(r.html));
  for (const [label, path] of [["unknown state", "/zzt-nope"], ["inactive state", `/${T}-offstate`], ["unknown city/service", `${st}/zzt-nope`], ["inactive city", `${st}/${T}-offcity`], ["inactive service", `${st}/${T}-hidden`], ["city + unknown service", `${st}/${T}-city/zzt-nope`], ["unknown city + service", `${st}/zzt-nope/${T}-wedding`], ["city + inactive service", `${st}/${T}-city/${T}-hidden`]]) {
    r = await L(path);
    check(`listing 404: ${label}`, isNF(r.html) && !has(r.html, `ZZT A ${T}`), `status ${r.status}`);
  }

  // ---- service page
  r = await get(`/services/${T}-wedding`);
  check("service page: packages of that service only", r.status === 200 && has(r.html, `ZZT A ${T}`) && has(r.html, "₹4,500") && !has(r.html, "ZZTBirthday"));
  r = await get(`/services/${T}-hidden`);
  check("service page: inactive service -> not found", isNF(r.html));
  r = await get(`/services/zzt-nope`);
  check("service page: unknown slug -> not found", isNF(r.html));

  // ---- photographer profile
  const pa = `/phone-photographers/p/${ids.ASlug}`;
  r = await get(pa);
  const html = r.html;
  check("profile: name, about, location", r.status === 200 && has(html, `ZZT A ${T}`) && has(html, `About A ${T}`) && has(html, `ZZT City ${T}`) && has(html, `ZZT State ${T}`));
  // The round avatar is the profile photo; the logo is only its fallback when there is no photo.
  check("profile: banner and profile photo images (logo only as the avatar fallback)", [img("A-banner"), img("A-dp")].every((u) => has(html, u) || has(html, encodeURIComponent(u))) && !has(html, img("A-logo")));
  check("profile: active smartphone models only", has(html, `ZZT Phone ${T}`) && !has(html, `ZZT Old Phone ${T}`) && has(html, `ZZT Brand ${T}`));
  // Phone links exist only inside the contact notice (checked in the browser tests); the page offers the buttons.
  check("profile: contact buttons and Instagram link, no bare phone links in the page", has(html, "Call") && has(html, "WhatsApp") && !has(html, 'href="tel:') && !has(html, 'href="https://wa.me/') && has(html, "https://instagram.com/zzt"));
  check("profile: no email / user id leaked", !/@example|user_id/.test(html));
  check("profile: services with published packages only (no inactive service, no empty one)", has(html, `ZZT Wedding ${T}`) && has(html, `ZZT Birthday ${T}`) && !has(html, `ZZT Hidden ${T}`));
  check("profile: 'Other services' tabs link to the same page with ?service= (no separate pages)", has(html, "Other services") && (has(html, `href="${pa}?service=${T}-wedding"`) || has(html, `href="${pa}?service=${T}-birthday"`)) && !has(html, `href="${pa}/`));
  check("profile: shows ONE service at a time (not all packages at once)", !(has(html, `ZZTBasic${T}`) && has(html, `ZZTBirthdayBasic${T}`)));
  for (const [label, slug] of [["pending", ids.BSlug], ["rejected", ids.CSlug], ["unknown", "zzt-nope"]]) {
    r = await get(`/phone-photographers/p/${slug}`);
    check(`profile 404: ${label} photographer`, isNF(r.html) && !has(r.html, "ZZT B ") && !has(r.html, "b-approved"));
  }

  // ---- one page per photographer; ?service= switches the service shown
  const sp = (await get(`${pa}?service=${T}-wedding`)).html;
  check("profile ?service=wedding: '<Service> packages' section", new RegExp(`>ZZT Wedding ${T}(<!-- -->)? packages</h2>`).test(sp));
  check("profile ?service=wedding: Basic and Standard shown; draft Premium not shown at all (levels not offered are omitted)", has(sp, `ZZTBasic${T}`) && has(sp, `ZZTStandard${T}`) && !has(sp, "ZZTPremiumDraft") && !has(sp, 'aria-label="Premium package"'));
  check("profile ?service=wedding: sections ordered Basic < Standard", order(sp, ['aria-label="Basic package"', 'aria-label="Standard package"']) === null);
  check("profile ?service=wedding: inclusions + main package image; no description text or thumbnails", has(sp, `Incl one ZZTBasic${T}`) && has(sp, "ZZTBasic" + T.replace(/\W/g, "") + "-0") && !has(sp, `Short ZZTBasic${T}`) && !has(sp, `Detail ZZTBasic${T}`) && !has(sp, "ZZTBasic" + T.replace(/\W/g, "") + "-1"));
  check("profile ?service=wedding: prices (offer, struck base)", has(sp, "₹4,500") && /<s[^>]*>₹6,000<\/s>/.test(sp) && has(sp, "₹12,000") && !/<s[^>]*>₹12,000<\/s>/.test(sp));
  const tab = (slug) => (sp.match(new RegExp(`<a[^>]*href="${pa}\\?service=${T}-${slug}"[^>]*>|<a[^>]*aria-current="true"[^>]*href="${pa}\\?service=${T}-${slug}"[^>]*>`)) ?? [""])[0];
  check("profile ?service=wedding: other services' packages NOT shown, birthday offered as a tab, wedding tab marked current", !has(sp, `ZZTBirthdayBasic${T}`) && tab("birthday") !== "" && !tab("birthday").includes("aria-current") && tab("wedding").includes("aria-current=\"true\""), `${tab("wedding")} | ${tab("birthday")}`);
  check("profile ?service=wedding: Reviews block, no draft/other-photographer packages", has(sp, ">Reviews<") && !has(sp, "ZZTHiddenSvc") && !has(sp, "ZZTPending") && !has(sp, "ZZTOffCity"));
  check("profile ?service=wedding: no per-package routes", !/href="\/packages?\//.test(sp));
  check("profile ?service=wedding: portfolio = that service's approved images only (not the whole portfolio)", has(sp, "svc-approved") && !has(sp, "gen-approved") && !/svc-pending|svc-rejected|svc-inactive|gen-pending|b-approved/.test(sp));
  check("portfolio ?service=wedding: Portfolio shows its 2 portfolio videos (youtube-nocookie embeds), then Photos, then Reviews", has(sp, "youtube-nocookie.com/embed/aaaaaaaaaA1") && has(sp, "youtube-nocookie.com/embed/bbbbbbbbbB2") && !has(sp, "ccccccccc") && !has(sp, "ddddddddd") && order(sp, ['aria-label="Basic package"', ">Videos<", ">Photos<", ">Reviews<"]) === null);
  const bd = (await get(`${pa}?service=${T}-birthday`)).html;
  check("portfolio ?service=birthday: its own video and exactly 8 photos (10 exist)", has(bd, "embed/cccccccccC3") && !has(bd, "aaaaaaaaaA1") && (bd.replace(/<script[\s\S]*?<\/script>/g, "").match(/<img[^>]*bday-\d/g) ?? []).length === 8 && has(bd, "bday-0"));
  check("profile ?service=birthday: wedding images not loaded", !has(bd, "svc-approved") && !has(bd, "gen-approved"));
  check("profile ?service=birthday: shows birthday packages only, wedding becomes a tab", has(bd, `ZZTBirthdayBasic${T}`) && !has(bd, `ZZTBasic${T}`) && has(bd, `href="${pa}?service=${T}-wedding"`));
  const unk = (await get(`${pa}?service=zzt-nope`)).html;
  check("profile ?service=unknown falls back to the first service (no 404)", has(unk, `ZZT A ${T}`) && !isNF(unk));
  for (const [label, path] of [["service of this photographer", `${pa}/${T}-wedding`], ["pending photographer", `/phone-photographers/p/${ids.BSlug}/${T}-wedding`]]) {
    r = await fetch(APP + path, { redirect: "manual" });
    const loc = r.headers.get("location");
    check(`old service URL redirects (308) to the profile with ?service=: ${label}`, r.status === 308 && new URL(loc, APP).pathname === path.split("/").slice(0, 4).join("/") && new URL(loc, APP).searchParams.get("service") === `${T}-wedding`, `status ${r.status} -> ${loc}`);
  }
  r = await get(`${pa}/${T}-wedding/extra`);
  check("three-segment profile URL is a 404", isNF(r.html));

  // ---- misc
  r = await get("/locations");
  check("locations: active states/cities from the DB with photographer counts", has(r.html, `ZZT City ${T}`) && !has(r.html, `ZZT Off City ${T}`) && !has(r.html, `ZZT Off State ${T}`));
  for (const path of ["/", "/search", "/phone-photographers", pa, "/locations"]) {
    r = await get(path);
    check(`responsive meta + mobile menu on ${path.replace(T, "…")}`, has(r.html, 'name="viewport"') && has(r.html, "lg:hidden"));
  }
}

async function browserTests() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const pa = `/phone-photographers/p/${ids.ASlug}`;
    for (const [label, w, h] of [["mobile 375", 375, 800], ["tablet 768", 768, 1024], ["desktop 1280", 1280, 900]]) {
      const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
      for (const path of ["/", `/search?service=${T}-wedding`, pa, `/phone-photographers/${T}-state`]) {
        await page.goto(APP + path, { waitUntil: "load" });
        await page.waitForSelector("h1", { timeout: 30000 }).catch(() => {}); // pages stream after the shell
        const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, h1: document.querySelectorAll("h1").length }));
        check(`browser ${label}: no horizontal scroll on ${path.replace(T, "…").slice(0, 60)}`, m.sw <= m.iw + 1 && m.h1 >= 1, JSON.stringify(m));
      }
      if (w === 1280) {
        await page.goto(APP + "/", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelectorAll("#city").length === 1 && document.body.innerText.includes("Browse Services") && document.body.innerText.includes("Featured Photographers"));
        const seq = await page.evaluate(() => {
          const els = [...document.querySelectorAll("header, h1, label[for=service], label[for=state], label[for=city], label[for=phone], label[for=price], h2")].filter((e) => !e.closest("[role=menu]"));
          return els.map((e) => (e.tagName === "LABEL" ? "L:" + e.textContent.trim() : e.tagName === "HEADER" ? "HEADER" : e.tagName + ":" + e.textContent.trim().slice(0, 40))).concat(document.querySelector("footer") ? ["FOOTER"] : []);
        });
        const SECTION_HEADS = { states: "H2:Browse States", featured: "H2:Featured Photographers", join: "H2:Shoot on a smartphone", services: "H2:Browse Services", faq: "H2:FAQs" };
        const skip = new Set([...hiddenSections].map((k) => SECTION_HEADS[k]).filter(Boolean)); // admin-hidden sections are not rendered
        const wantOrder = ["HEADER", "H1:ZZT Banner Heading", "L:Photography service", "L:State", "L:City", "L:Smartphone brand / model", "L:Price range", `H2:ZZT Wedding ${T} Packages`, "H2:Featured Photographers", "H2:Browse States", "H2:Shoot on a smartphone", "H2:Browse Services", "H2:FAQs", "FOOTER"].filter((x) => !skip.has(x));
        let at = -1, miss = null;
        for (const x of wantOrder) { const i = seq.findIndex((v, k) => k > at && v.startsWith(x.slice(0, 42))); if (i < 0) { miss = x; break; } at = i; }
        check("browser: home section order (header, banner, 5 filters, service packages, Featured, States, Become, Services, FAQs, footer)", miss === null, `missing/misordered "${miss}" in ${JSON.stringify(seq)}`);
      }
      if (w === 1280) {
        await page.goto(`${APP}/phone-photographers/p/${ids.ASlug}`, { waitUntil: "load" });
        await page.getByRole("button", { name: /call/i }).first().click();
        const notice = page.locator("dialog[open]");
        await notice.waitFor({ timeout: 10000 }).catch(() => {});
        const links = await notice.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
        check("browser: contact notice has the phone and WhatsApp links", links.includes("tel:+919876543210") && links.some((h) => h?.startsWith("https://wa.me/919876543211")), JSON.stringify(links));
        for (const path of ["/zzt-nope", `/phone-photographers/${T}-state/zzt-nope`, `/services/${T}-hidden`, "/phone-photographers/p/zzt-nope", `/phone-photographers/p/${ids.BSlug}`]) {
          await page.goto(APP + (path.startsWith("/zzt") || path.startsWith("/phone-photographers") || path.startsWith("/services") ? path : path), { waitUntil: "load" });
          await page.waitForFunction(() => document.body.innerText.includes("out of focus"), null, { timeout: 15000 }).catch(() => {});
          check(`browser: invalid slug shows the 404 page: ${path.replace(T, "…")}`, (await page.locator("body").innerText()).includes("out of focus"));
        }
      }
      if (w < 1024) {
        await page.goto(APP + "/");
        check(`browser ${label}: mobile menu button visible, desktop nav hidden`, (await page.getByRole("button", { name: /menu/i }).first().isVisible().catch(() => false)));
      }
      // Package card click opens that photographer's service page.
      if (w === 1280) {
        await page.goto(APP + `/search?service=${T}-wedding`, { waitUntil: "load" });
        await page.locator(`a[href="${pa}?service=${T}-wedding"]`).first().click();
        await page.waitForURL((u) => u.pathname === pa);
        await page.waitForFunction((n) => document.querySelector("h1")?.innerText.includes(n), `ZZT A ${T}`);
        const h1 = await page.locator("h1").first().innerText();
        check("browser: clicking a package card opens the photographer's page", h1.includes(`ZZT A ${T}`), `${page.url()} h1=${h1}`);
        // Home filters: submit with a service + price navigates with those params.
        await page.goto(APP + "/", { waitUntil: "load" });
        await page.waitForFunction(() => document.querySelectorAll("#city").length === 1);
        await page.waitForTimeout(1000); // hydration: the city list depends on the selected state
        await page.selectOption("#service", `${T}-wedding`);
        await page.selectOption("#state", `${T}-state`);
        await page.selectOption("#city", `${T}-city`);
        await page.selectOption("#price", "0-5000");
        await page.getByRole("button", { name: "Search" }).click();
        await page.waitForURL(/price=0-5000/);
        const url = new URL(page.url());
        check("browser: home filter form submits service/state/city/price", url.searchParams.get("service") === `${T}-wedding` && url.searchParams.get("city") === `${T}-city` && url.searchParams.get("price") === "0-5000", url.search);
      }
    }
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- run
if (process.argv.includes("--purge")) { await cleanup(); await sql.end(); console.log("purged"); process.exit(0); }
let server;
try {
  await seed();
  await dbVisibility();
  // A server already listening on PORT (e.g. `next dev`, which renders fixtures inserted after the last build) is reused.
  if (!(await fetch(APP).then(() => true, () => false))) server = spawn("npx", ["next", "start", "-p", PORT], { shell: true, stdio: "ignore" });
  for (let i = 0; i < 60; i++) { try { await fetch(APP); break; } catch { await new Promise((r) => setTimeout(r, 1000)); } }
  await refreshPublicCache();
  await httpTests();
  await browserTests();
} catch (e) {
  console.error("ERROR", e);
  failed++;
} finally {
  if (!process.argv.includes("--keep")) await cleanup().catch((e) => { console.error("CLEANUP FAILED", e); failed++; });
  if (server) await new Promise((done) => spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { shell: true, stdio: "ignore" }).on("exit", done));
  await sql.end();
}
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
