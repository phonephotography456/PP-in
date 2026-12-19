// Photographer onboarding wizard and the admin screens, end to end in a real browser against a running app
// (npm run build && npm start) and a DISPOSABLE local Supabase. Creates its own data and removes it.
//   PW_DIR=<playwright-core> CHROME_PATH=<chrome> node --env-file=.env.local scripts/test-portals-browser.mjs
import { createRequire } from "node:module";
import postgres from "postgres";
import sharp from "sharp";

const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(API).hostname)) throw new Error("Local Supabase only.");
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + extra}`); };

const tag = Date.now(), T = `zzp${tag.toString(36)}`, password = "Portal-Test-123";
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
const mkUser = async (email, role, meta) => (await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { role }, user_metadata: meta }) })).json());
const emails = { ph: `${T}-ph@example.test`, ad: `${T}-ad@example.test` };
const users = [await mkUser(emails.ph, "photographer", { business_name: `${T} Studio` }), await mkUser(emails.ad, "admin", {})];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const png = await sharp({ create: { width: 1200, height: 675, channels: 3, background: "#36c" } }).png().toBuffer();
const file = (name) => ({ name, mimeType: "image/png", buffer: png });
const session = async (email, portal, ip) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } });
  const r = await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email, password, portal } });
  if (!r.ok()) throw new Error(`login ${portal} ${r.status()}`);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  return page;
};
const go = async (page, path) => { await page.goto(APP + path, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(600); };
const until = async (fn) => { for (let i = 0; i < 60; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
const one = async (q) => (await q)[0];
// Delete confirmations: `answer` decides the next confirm() dialog; `seen` records its text.
let answer = true, seen = "";
const submit = (scope, label) => scope.locator(`button[type=submit]:text-is("${label}")`).first().click();

try {
  // ================= onboarding wizard =================
  const ph = await session(emails.ph, "photographer", "10.81.0.1");
  await go(ph, "/photographer/dashboard");
  await ph.waitForURL(/\/photographer\/setup/, { timeout: 15_000 }).catch(() => {}); // the redirect arrives with the streamed page
  check("onboarding: a new photographer is sent to the wizard", ph.url().includes("/photographer/setup"), ph.url());
  const me = () => one(sql`select * from photographers where user_id = ${users[0].id}`);

  await go(ph, "/photographer/setup?step=5");
  check("onboarding: steps cannot be skipped", (await ph.textContent("body")).includes("Step 1 of 5"));
  await ph.locator("input[name=businessName]").fill(`${T} Studio`);
  await ph.locator("input[name=phone]").fill("9876543210");
  await ph.locator("input[name=whatsapp]").fill("9876543210");
  await ph.locator("select[name=stateId]").selectOption({ index: 1 });
  await ph.locator("select[name=cityId]").selectOption({ index: 1 });
  await submit(ph, "Save and continue");
  check("onboarding step 1 saved", await until(async () => !!(await me()).city_id));

  await go(ph, "/photographer/setup?step=2");
  await ph.locator("input[type=file]").nth(0).setInputFiles(file("photo.png"));
  await until(async () => !!(await me()).profile_photo_url);
  await ph.locator("input[type=file]").nth(1).setInputFiles(file("banner.png"));
  check("onboarding step 2: photo and banner uploaded", await until(async () => !!(await me()).banner_url));

  await go(ph, "/photographer/setup?step=3");
  await ph.locator("textarea[name=about]").fill("Onboarding test.");
  await ph.locator("input[name=modelId]:not([disabled])").first().check();
  await submit(ph, "Save and continue");
  check("onboarding step 3: about and smartphone saved", await until(async () => (await sql`select 1 from photographer_phones where photographer_id = ${(await me()).id}`).length === 1));

  await go(ph, "/photographer/setup?step=4");
  await ph.locator("input[name=instagramUrl]").fill("https://instagram.com/portaltest");
  await submit(ph, "Save and continue");
  check("onboarding step 4: social link saved", await until(async () => !!(await me()).instagram_url));

  await go(ph, "/photographer/setup?step=5");
  await ph.locator("select[name=serviceId]").selectOption({ index: 1 });
  await submit(ph, "Choose service");
  await ph.locator("input[name=basePrice]").fill("5000");
  await ph.locator("input[name=offerPrice]").fill("4000");
  await ph.locator("input[name=reelsCount]").fill("1");
  await ph.locator("input[name=editedPhotosCount]").fill("20");
  await ph.locator("input[name=deliveryDays]").fill("5");
  await ph.locator("input[aria-label='Inclusion 1']").fill("Two hours");
  await ph.locator("input[type=file]").setInputFiles(file("pkg.png"));
  await ph.locator("form:has(input[name=basePrice]) button[type=submit]").click();
  const pkg = async () => one(sql`select k.*, (select count(*)::int from package_images i where i.package_id = k.id) imgs from packages k where photographer_id = ${(await me()).id}`);
  check("onboarding step 5: first package with banner", await until(async () => (await pkg())?.imgs === 1));
  await go(ph, "/photographer/setup?step=5");
  await submit(ph, "Submit for review and go to dashboard");
  check("onboarding: finished, package submitted for review", await until(async () => (await me()).onboarding_completed && (await pkg()).status === "pending_review"));
  await go(ph, "/photographer/setup");
  check("onboarding: wizard closed afterwards", ph.url().includes("/photographer/dashboard"), ph.url());

  // ================= admin =================
  const ad = await session(emails.ad, "admin", "10.81.0.2");
  ad.on("dialog", (d) => { seen = d.message(); return answer ? d.accept() : d.dismiss(); });
  const phId = (await me()).id, slug = (await me()).slug;

  await go(ad, "/admin/dashboard");
  const want = await one(sql`select count(*)::int total, count(*) filter (where status='approved')::int approved, count(*) filter (where status='pending')::int pending,
    count(*) filter (where status='rejected')::int rejected, (select count(*)::int from packages) packages from photographers`);
  const main = await ad.locator("main").innerText();
  for (const [label, n] of [["Photographers", want.total], ["Approved", want.approved], ["Pending", want.pending], ["Rejected", want.rejected], ["Packages", want.packages]])
    check(`dashboard statistic "${label}" matches the database (${n})`, new RegExp(`${label}\\s+${n}\\b`, "i").test(main) || new RegExp(`\\b${n}\\s+${label}`, "i").test(main), main.slice(0, 200));
  const queue = await one(sql`select (select count(*)::int from packages where status='pending_review') p, (select count(*)::int from service_reviews where status='pending') r, (select count(*)::int from portfolio_images where status='pending_review') i`);
  check("dashboard queue counts match", main.includes(`${queue.p} packages awaiting review`) && main.includes(`${queue.i} portfolio images awaiting review`));

  // ---- photographers
  const view = `/admin/photographers?view=${phId}`;
  const detail = () => ad.locator("section.card").first();
  await go(ad, view);
  answer = false; await submit(ad.locator("main"), "Reject"); await ad.waitForTimeout(1200);
  check("reject asks for confirmation; cancel changes nothing", /Reject this photographer/.test(seen) && (await me()).status === "pending", seen);
  answer = true;
  await submit(ad.locator("main"), "Approve");
  check("approve photographer also publishes the submitted package", await until(async () => (await me()).status === "approved" && (await pkg()).status === "published"));
  check("approved profile is public", (await fetch(`${APP}/phone-photographers/p/${slug}`)).status === 200);
  await go(ad, view);
  await detail().locator("input[name=name]").fill(`${T} Renamed`);
  await submit(detail(), "Save details");
  check("admin edits photographer details", await until(async () => (await me()).business_name === `${T} Renamed`));
  await go(ad, view);
  await submit(ad.locator("main"), "Deactivate");
  check("deactivate (confirmed)", /Deactivate\?/.test(seen) && await until(async () => (await me()).status === "inactive"), seen);
  await ad.waitForTimeout(Number(process.env.MEMO_MS ?? 61_000));
  check("deactivated profile is not public", await until(async () => (await fetch(`${APP}/phone-photographers/p/${slug}`)).status === 404));
  await go(ad, view);
  await submit(ad.locator("main"), "Reactivate");
  check("reactivate", await until(async () => (await me()).status === "approved"));

  // ---- packages
  const row = () => ad.locator("tr", { hasText: `${T} Renamed` });
  await go(ad, `/admin/packages?photographer=${phId}`);
  await submit(row(), "Unpublish");
  check("unpublish package", await until(async () => (await pkg()).status === "inactive"));
  await go(ad, `/admin/packages?photographer=${phId}`);
  await submit(row(), "Publish");
  check("publish package", await until(async () => (await pkg()).status === "published"));
  await sql`update packages set status = 'pending_review' where photographer_id = ${phId}`;
  await go(ad, `/admin/packages?photographer=${phId}`);
  await submit(row(), "Reject");
  check("reject package", await until(async () => (await pkg()).status === "rejected"));

  // ---- portfolio image moderation
  const [seg] = await sql`select id from portfolio_segments where photographer_id = ${phId} limit 1`;
  const [img] = await sql`insert into portfolio_images (segment_id, image_url, status) values (${seg.id}, ${(await me()).banner_url}, 'pending_review') returning id`;
  const card = () => ad.locator("div.card", { hasText: `${T} Renamed` }).first();
  const imgStatus = async () => (await one(sql`select status from portfolio_images where id = ${img.id}`)).status;
  for (const [label, filter, want2] of [["Approve", "pending_review", "approved"], ["Hide", "approved", "inactive"], ["Approve", "inactive", "approved"]]) {
    await go(ad, `/admin/portfolio?status=${filter}`);
    await submit(card(), label);
    check(`portfolio image: ${label} -> ${want2}`, await until(async () => (await imgStatus()) === want2));
  }

  // ---- master data (brand, model, service)
  const tab = async (name) => { await go(ad, "/admin/master-data"); await ad.getByRole("tab", { name }).click(); };
  const line = (name) => ad.locator("tr", { has: ad.getByText(name, { exact: true }) }).first();
  for (const [tabName, table, add] of [["Smartphone Brands", "smartphone_brands", "Add brand"], ["Smartphone Models", "smartphone_models", "Add model"], ["Services", "services", "Add service"]]) {
    const name = `${T} ${add.slice(4)}`;
    await tab(tabName);
    const form = ad.locator("form", { has: ad.locator(`button:text-is("${add}")`) });
    if (table === "smartphone_models") await form.locator("select[name=brandId]").selectOption({ index: 1 });
    await form.locator("input[name=name]").fill(name);
    await submit(form, add);
    check(`master data: ${add}`, await until(async () => (await sql`select 1 from ${sql(table)} where name = ${name}`).length === 1));
    await tab(tabName);
    await line(name).locator("summary:text-is('Edit')").click();
    await line(name).locator("details input[name=sortOrder]").fill("77");
    await submit(line(name).locator("details"), "Save");
    check(`master data: edit ${add.slice(4)}`, await until(async () => (await sql`select 1 from ${sql(table)} where name = ${name} and sort_order = 77`).length === 1));
    await tab(tabName);
    await submit(line(name), "Deactivate");
    check(`master data: deactivate ${add.slice(4)}`, await until(async () => (await sql`select 1 from ${sql(table)} where name = ${name} and status = 'inactive'`).length === 1));
    await tab(tabName);
    answer = false; seen = ""; await submit(line(name), "Delete"); await ad.waitForTimeout(1200);
    check(`delete confirmation (${add.slice(4)}): cancel keeps the record`, /Delete permanently/.test(seen) && (await sql`select 1 from ${sql(table)} where name = ${name}`).length === 1, seen);
    answer = true; await submit(line(name), "Delete");
    check(`delete confirmation (${add.slice(4)}): accept deletes`, await until(async () => (await sql`select 1 from ${sql(table)} where name = ${name}`).length === 0));
  }

  // ---- locations, with an admin image upload
  await go(ad, "/admin/locations");
  await ad.locator("summary:text-is('Add state')").click();
  const addState = ad.locator("form", { has: ad.locator("button:text-is('Add state')") });
  await addState.locator("input[name=name]").fill(`${T} State`);
  await addState.locator("input[type=file]").setInputFiles(file("state.png"));
  await until(async () => (await addState.locator("input[name=bannerImageUrl]").inputValue()) !== "");
  await submit(addState, "Add state");
  const state = () => one(sql`select * from states where name = ${`${T} State`}`);
  check("admin adds a state with an uploaded banner image", await until(async () => !!(await state())?.banner_image_url));
  const url = (await state()).banner_image_url;
  check("uploaded admin image is served", (await fetch(url)).status === 200);
  await go(ad, "/admin/locations");
  const box = () => ad.locator("section.card", { has: ad.getByRole("heading", { name: `${T} State` }) });
  await box().locator("summary:text-is('Add city')").click();
  const addCity = box().locator("form", { has: ad.locator("button:text-is('Add city')") });
  await addCity.locator("input[name=name]").fill(`${T} City`);
  await submit(addCity, "Add city");
  check("admin adds a city", await until(async () => (await sql`select 1 from cities where name = ${`${T} City`}`).length === 1));
  await go(ad, "/admin/locations");
  await submit(box().locator("li", { hasText: `${T} City` }), "Delete");
  check("admin deletes an unused city (confirmed)", await until(async () => (await sql`select 1 from cities where name = ${`${T} City`}`).length === 0));
  await go(ad, "/admin/locations");
  await submit(box(), "Delete");
  check("admin deletes an unused state (confirmed)", await until(async () => !(await state())));

  await go(ph, "/photographer/dashboard");
  check("photographer cannot open admin screens", await (async () => { await go(ph, "/admin/master-data"); return !ph.url().includes("/admin/"); })(), ph.url());
} catch (e) {
  console.error(e);
  results.push(false);
} finally {
  await browser.close();
  await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: users[1].id, role: "authenticated" })}, true)`;
    await tx`delete from photographers where user_id = ${users[0].id}`;
  }).catch((e) => console.log("cleanup:", e.message));
  for (const t of ["smartphone_models", "smartphone_brands", "services", "cities", "states"]) await sql`delete from ${sql(t)} where name like ${T + "%"}`.catch((e) => console.log("cleanup:", e.message));
  for (const u of users) await fetch(`${API}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: hdr });
  await sql.end();
  const bad = results.filter((r) => !r).length;
  console.log(bad ? `\n${bad} FAILED of ${results.length}` : `\nAll ${results.length} portal checks passed (test data removed).`);
  process.exit(bad ? 1 : 0);
}
