// Form-level photographer panel tests: drives the real forms in headless Chrome against a running
// dev server + local Supabase, then removes everything it created.
// Needs playwright-core (not a project dependency):  npm i playwright-core --prefix <dir>
//   PW_DIR=<dir>/node_modules/playwright-core node --env-file=.env.local scripts/test-forms.mjs
// Package banners are uploaded through the real Add package dialog (to R2, removed at the end); portfolio image rows
// are inserted by SQL. Upload validation in depth is covered by scripts/test-uploads.mjs.
import { createRequire } from "node:module";
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import postgres from "postgres";
import sharp from "sharp";

const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const s3 = new S3Client({
  region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
});
const results = [];
let last = "";
const check = (name, ok, extra = last) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + extra}`); };
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };

const tag = Date.now();
const email = `forms${tag}@example.test`;
let password = "Forms-Test-123";
const mkUser = async (em, name) => (await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email: em, password, email_confirm: true, app_metadata: { role: "photographer" }, user_metadata: { business_name: name } }) })).json());
const me = await mkUser(email, "Forms Studio");
const other = await mkUser(`other${tag}@example.test`, "Other Studio");
const userIds = [me.id, other.id];

const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.7.${tag % 250}.1` } });
const page = await ctx.newPage();
page.on("dialog", (d) => d.accept());
// After a server action, Chrome can keep the router's unread prefetch streams open, so "networkidle" may never come.
const go = async (p) => { await page.goto(APP + p, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); };

/** Click a form's submit button; return its alert/status text (or "" if none) after the action settles. */
async function send(form, button) {
  const btn = button ?? form.locator("button[type=submit]").first();
  const msg = form.locator("[role=alert], [role=status]").first();
  const read = async () => ((await msg.count()) ? ((await msg.textContent())?.trim() ?? "") : "");
  const prev = await read();
  await btn.click();
  const end = Date.now() + 8000;
  while (Date.now() < end) { // wait for a new result to replace the previous one
    await page.waitForTimeout(150);
    const now = await read();
    if (now !== prev && now !== "") { last = now; await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); return now; }
  }
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  return (last = await read() === prev ? (prev ? prev : "") : await read());
}
/** Forms that re-mount after success lose their message; DB state decides, message must be exact or absent. */
const soft = (m, want) => m === want || m === "";
const dbPh = async () => (await sql`select * from photographers where user_id = ${me.id}`)[0];
const pkgs = async () => sql`select p.*, (select count(*)::int from package_images i where i.package_id = p.id) as imgs from packages p where photographer_id = ${(await dbPh()).id} order by level`;
const tier = (level) => page.locator("div.overflow-hidden.border.border-line, div.border-dashed.border-line.p-4").filter({ has: page.getByText(level, { exact: true }) }).first();
const poll = async (q) => { for (let i = 0; i < 60; i++) { const rows = await q(); if (rows.length) return rows; await page.waitForTimeout(250); } return []; };
const bannerPng = await sharp({ create: { width: 1200, height: 675, channels: 3, background: "#36c" } }).png().toBuffer();
const actBtn = (scope, label) => scope.locator("form", { has: page.locator(`button:text-is("${label}")`) }).first();
const setStatus = async (s) => { await sql`update photographers set status = ${s} where user_id = ${me.id}`; };

try {
  // ---- login through the real login endpoint (cookies land in the browser context) ----
  const login = await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email, password, portal: "photographer" } });
  check("login", login.ok());
  // New accounts are sent to the 5-step setup (0036); these checks cover the panel behind it.
  await sql`update photographers set onboarding_completed = true where user_id = ${me.id}`;
  await go("/photographer/dashboard");
  await page.locator("main", { hasText: "Forms Studio" }).waitFor({ timeout: 15_000 }).catch(() => {}); // the page streams after the shell
  check("dashboard renders pending status + own name", (await page.textContent("main")).includes("Forms Studio") && (await page.textContent("main")).includes("Pending"));
  check("dashboard hides public profile link while pending", (await page.locator("a:has-text('View public profile')").count()) === 0);

  // ---- saveProfile ----
  await go("/photographer/profile");
  let form = page.locator("form").filter({ has: page.locator("input[name=businessName]") });
  await form.locator("input[name=phone]").fill("abc");
  check("saveProfile: invalid phone rejected", /10-digit mobile number/i.test(await send(form)));
  await form.locator("input[name=phone]").fill("9876543210");
  await form.locator("input[name=whatsapp]").fill("9876543210");
  await form.locator("select[name=stateId]").selectOption({ index: 1 });
  await form.locator("select[name=cityId]").selectOption({ index: 1 });
  await form.locator("input[name=modelId]:not([disabled])").first().check();
  await form.locator("textarea[name=about]").fill("Form test about.");
  await form.locator("input[name=instagramUrl]").fill("http://insecure.test/x");
  check("saveProfile: non-https social link rejected", /https/i.test(await send(form)));
  await form.locator("input[name=instagramUrl]").fill("https://instagram.com/formtest");
  check("saveProfile: valid save", (await send(form)) === "Profile saved.");
  let row = await dbPh();
  check("saveProfile: persisted (phone, city, about, instagram, model, completeness)",
    row.phone === "9876543210" && !!row.city_id && row.about === "Form test about." && row.instagram_url === "https://instagram.com/formtest"
    && (await sql`select 1 from photographer_phones where photographer_id = ${row.id}`).length === 1 && row.is_profile_complete === true);
  check("saveProfile: status untouched (still pending)", row.status === "pending");
  await form.locator("input[name=modelId]:not([disabled])").first().uncheck();
  await send(form);
  check("saveProfile: unchecking a model removes it", (await sql`select 1 from photographer_phones where photographer_id = ${row.id}`).length === 0);

  // ---- addService / removeService ----
  await go("/photographer/services");
  const addForm = page.locator("form").filter({ has: page.locator("select[name=serviceId]") });
  await addForm.locator("select[name=serviceId]").selectOption({ index: 1 });
  check("addService", (await send(addForm)) === "Service added." && (await sql`select 1 from photographer_services where photographer_id = ${row.id}`).length === 1);
  await go("/photographer/services");
  await send(actBtn(page, "Remove service"));
  check("removeService: removed", (await sql`select 1 from photographer_services where photographer_id = ${row.id}`).length === 0);
  await go("/photographer/services");
  await page.locator("select[name=serviceId]").selectOption({ index: 1 });
  await send(page.locator("form").filter({ has: page.locator("select[name=serviceId]") }));
  await go("/photographer/services");
  const svcId = (await sql`select service_id from photographer_services where photographer_id = ${row.id}`)[0].service_id;

  // ---- savePackage: create (Add package dialog: fixed level name, prices, inclusion lines, required banner image) ----
  const addDialog = async (level) => { await go("/photographer/services"); await tier(level).locator("button:text-is('Add package')").click(); return page.locator("dialog[open] form").first(); };
  const fillNew = async (f, base, offer, lines) => {
    await f.locator("input[name=basePrice]").fill(base);
    await f.locator("input[name=offerPrice]").fill(offer);
    await f.locator("input[name=reelsCount]").fill("2");
    await f.locator("input[name=editedPhotosCount]").fill("25");
    await f.locator("input[name=deliveryDays]").fill("7");
    for (const [i, text] of lines.entries()) {
      if (i > 0 && !(await f.locator(`input[aria-label='Inclusion ${i + 1}']`).count())) await f.locator("button:text-is('+ Add line')").click();
      await f.locator(`input[aria-label='Inclusion ${i + 1}']`).fill(text);
    }
    await f.locator("input[type=file]").setInputFiles({ name: "banner.png", mimeType: "image/png", buffer: bannerPng });
  };
  form = await addDialog("Basic");
  await fillNew(form, "3000", "3500", ["1 hour", "", "20 photos"]);
  check("savePackage: offer > base rejected", /must be less than/i.test(await send(form)) && (await pkgs()).length === 0);
  await fillNew(form, "1498", "1498", []);
  check("savePackage: price below ₹1499 rejected", /at least/i.test(await send(form)) && (await pkgs()).length === 0);
  await fillNew(form, "6,999", "4,999", []);
  await form.locator("button[type=submit]").click();
  let [basic] = await poll(async () => (await pkgs()).filter((k) => k.imgs === 1));
  check("savePackage: create Basic as a draft with its banner uploaded (prices, fixed name, inclusions normalised)",
    basic?.status === "draft" && basic.name === "Basic" && basic.offer_price === "4999.00" && basic.base_price === "6999.00" && basic.price === "4999.00" && basic.inclusions === "1 hour\n20 photos" && basic.imgs === 1,
    JSON.stringify(basic));
  form = await addDialog("Premium");
  await fillNew(form, "25000", "19999", ["everything"]);
  await form.locator("button[type=submit]").click();
  await poll(async () => (await pkgs()).filter((k) => k.level === "premium" && k.imgs === 1));
  check("savePackage: incomplete tiers allowed (Basic + Premium, no Standard)", (await pkgs()).map((p) => p.level).join() === "basic,premium");

  // ---- savePackage: edit ----
  const editDialog = async (level) => { await go("/photographer/services"); await tier(level).locator("button:text-is('Edit')").click(); return page.locator("dialog[open]"); };
  let dlg = await editDialog("Basic");
  form = dlg.locator("form").filter({ has: page.locator("input[name=basePrice]") }).first();
  await form.locator("textarea[name=detailedDescription]").fill("Edited description");
  check("savePackage: edit draft", soft(await send(form), "Package saved.") && (await pkgs())[0].detailed_description === "Edited description");

  // ---- movePackage: submit / withdraw, banner rule ----
  await sql`delete from package_images where package_id = ${(await pkgs())[1].id}`; // Premium (draft) loses its banner
  await go("/photographer/services");
  check("panel flags the missing banner", (await tier("Premium").textContent()).includes("Banner image missing"));
  check("movePackage submit: blocked without a banner image", /banner image/i.test(await send(actBtn(tier("Premium"), "Submit for review"))) && (await pkgs())[1].status === "draft");
  await go("/photographer/services");
  check("movePackage submit: ok with the banner", soft(await send(actBtn(tier("Basic"), "Submit for review")), "Submitted for review.") && (await pkgs())[0].status === "pending_review");
  await go("/photographer/services");
  check("movePackage withdraw: pending_review -> draft", soft(await send(actBtn(tier("Basic"), "Withdraw")), "Moved back to draft.") && (await pkgs())[0].status === "draft");
  await go("/photographer/services");
  await send(actBtn(tier("Basic"), "Submit for review"));

  // ---- no publish control + tampered forms ----
  await go("/photographer/services");
  check("no Publish/Approve control exists in the photographer UI", (await page.locator("button:text-matches('publish|approve', 'i')").count()) === 0);
  let t = tier("Basic");
  const wd = actBtn(t, "Withdraw");
  await wd.locator("input[name=move]").evaluate((el) => (el.value = "publish"));
  check("tampered move=publish rejected", (await send(wd)) === "Invalid action." && (await pkgs())[0].status === "pending_review");
  const [otherPh] = await sql`insert into photographers (user_id, business_name, slug, status) values (${other.id}, 'Other Studio', ${"other-" + tag}, 'approved') returning id`;
  const [otherPkg] = await sql`insert into packages (photographer_id, service_id, level, name, base_price, offer_price) values (${otherPh.id}, ${svcId}, 'basic', 'Other pkg', 2500, 2500) returning id`;
  await sql`insert into photographer_services (photographer_id, service_id) values (${otherPh.id}, ${svcId}) on conflict do nothing`;
  await go("/photographer/services");
  t = tier("Basic");
  const wd2 = actBtn(t, "Withdraw");
  await wd2.locator("input[name=id]").evaluate((el, v) => (el.value = v), otherPkg.id);
  check("tampered package id (other photographer) rejected", (await send(wd2)) === "Package not found.");
  const [{ status: otherStatus }] = await sql`select status from packages where id = ${otherPkg.id}`;
  check("other photographer's package untouched", otherStatus === "draft");

  // ---- live package: an edit sends it back to review; the only banner of a published package cannot be removed ----
  basic = (await pkgs())[0];
  await sql`update packages set status = 'published' where id = ${basic.id}`; // admin action (superuser)
  dlg = await editDialog("Basic");
  form = dlg.locator("form").filter({ has: page.locator("input[name=basePrice]") }).first();
  await form.locator("input[name=basePrice]").fill("7000");
  await form.locator("input[name=offerPrice]").fill("5500");
  const editMsg = await send(form);
  check("savePackage: editing a live package sends it back to review", soft(editMsg, "Package saved and sent for approval.") && (await pkgs())[0].status === "pending_review", editMsg);
  check("price edit stored (base 7000 / offer 5500, legacy price mirrors offer)", await pkgs().then(([k]) => k.base_price === "7000.00" && k.offer_price === "5500.00" && k.price === "5500.00"));
  await go("/photographer/services");
  check("panel shows offer price with struck-through base price", (await tier("Basic").locator("s:has-text('7,000')").count()) === 1 && (await tier("Basic").textContent()).includes("5,500"));
  dlg = await editDialog("Basic");
  form = dlg.locator("form").filter({ has: page.locator("input[name=basePrice]") }).first();
  check("edit form prefilled with existing base/offer", (await form.locator("input[name=basePrice]").inputValue()) === "7000" && (await form.locator("input[name=offerPrice]").inputValue()) === "5500");
  await form.locator("input[name=offerPrice]").fill("8000");
  check("edit: offer above base rejected, stored values unchanged", /must be less than/i.test(await send(form)) && await pkgs().then(([k]) => k.offer_price === "5500.00"));
  await sql`update packages set status = 'published' where id = ${basic.id}`;
  dlg = await editDialog("Basic");
  // A live package must keep its banner, so the dialog offers Replace only (the database refuses the delete too).
  check("live package: no Remove control for its banner, only Replace", (await dlg.getByRole("button", { name: "Remove", exact: true }).count()) === 0 && (await dlg.getByText("Replace banner image").count()) > 0);
  await sql`update packages set status = 'rejected' where id = ${basic.id}`;
  await go("/photographer/services");
  check("movePackage: rejected package can be resubmitted", soft(await send(actBtn(tier("Basic"), "Submit for review")), "Submitted for review."));

  // ---- deletePackage / service removal guard ----
  await go("/photographer/services");
  check("removeService hidden while service has packages", (await page.locator("button:text-is('Remove service')").count()) === 0);
  check("deletePackage", soft(await send(actBtn(tier("Premium"), "Delete")), "") && (await pkgs()).map((p) => p.level).join() === "basic");
  await sql`update packages set status = 'inactive' where id = ${basic.id}`;
  await go("/photographer/services");
  check("inactive (admin-deactivated) package shows no Edit/Delete controls", (await tier("Basic").locator("button:text-is('Delete')").count()) === 0 && (await tier("Basic").locator("button:text-is('Edit')").count()) === 0);
  await sql`update packages set status = 'draft' where id = ${basic.id}`;
  await go("/photographer/services");
  await send(actBtn(tier("Basic"), "Delete"));
  check("deletePackage: Basic deleted with its images", (await pkgs()).length === 0 && (await sql`select 1 from package_images where package_id = ${basic.id}`).length === 0);

  // ---- portfolio (0037: one per service, created when a package is saved) ----
  // The portfolio is listed only while the service has a package (all were deleted above).
  const [pfPkg] = await sql`insert into packages (photographer_id, service_id, level, name, base_price, offer_price) values (${row.id}, ${svcId}, 'basic', 'Basic', 3000, 2500) returning id`;
  const [seg] = await sql`select * from portfolio_segments where photographer_id = ${row.id}`;
  check("portfolio: one segment per service with a package", !!seg);
  await go("/photographer/portfolio");
  const videoForm = () => page.locator("form").filter({ has: page.locator(`input[name=id][value="${seg.id}"]`) }).filter({ has: page.locator("button:text-is('Save videos')") });
  const videos = async () => (await sql`select video_urls from portfolio_segments where id = ${seg.id}`)[0].video_urls;
  form = videoForm();
  await form.locator("input:not([type=hidden])").first().fill("https://example.com/nope");
  await form.evaluate((el) => el.setAttribute("novalidate", ""));
  check("portfolio video: non-YouTube link rejected", /youtube/i.test(await send(form)) && (await videos()).length === 0);
  await form.locator("input:not([type=hidden])").first().fill("https://youtu.be/dQw4w9WgXcQ");
  await send(form);
  check("portfolio video: YouTube link saved", (await videos()).length === 1);
  await sql`insert into portfolio_images (segment_id, image_url) values (${seg.id}, 'https://x.test/pi.jpg')`;
  await go("/photographer/portfolio");
  check("portfolio image listed as Pending review", (await page.textContent("main")).includes("Pending review"));
  check("no approve control in portfolio UI", (await page.locator("button:text-matches('approve|publish', 'i')").count()) === 0);
  const imgDel = () => page.locator("section").first().locator("form", { has: page.locator(`button[type=submit]:text-is("✕")`) }).first(); // video rows also have a ✕
  await send(imgDel());
  check("deletePortfolioImage", (await sql`select 1 from portfolio_images where segment_id = ${seg.id}`).length === 0);
  const [oSeg] = await sql`insert into portfolio_segments (photographer_id, name, slug) values (${otherPh.id}, 'O', 'o') returning id`;
  const [oImg] = await sql`insert into portfolio_images (segment_id, image_url) values (${oSeg.id}, 'https://x.test/o.jpg') returning id`;
  await sql`insert into portfolio_images (segment_id, image_url) values (${seg.id}, 'https://x.test/pi2.jpg')`;
  await go("/photographer/portfolio");
  const del = imgDel();
  await del.locator("input[name=id]").evaluate((el, v) => (el.value = v), oImg.id);
  check("tampered portfolio image id (other photographer) rejected", (await send(del)) === "Image not found." && (await sql`select 1 from portfolio_images where id = ${oImg.id}`).length === 1);

  // ---- status restrictions through the forms ----
  // (the portfolio fixture package stays until the video checks are done)
  for (const status of ["rejected", "inactive"]) {
    await setStatus(status);
    if (status === "inactive") {
      // A deactivated account has no panel at all: every page leads to the notice, so no form can be submitted.
      for (const path of ["/photographer/portfolio", "/photographer/services", "/photographer/dashboard"]) {
        await go(path);
        await page.waitForURL(/\/photographer\/deactivated/, { timeout: 15_000 }).catch(() => {});
        check(`inactive: ${path} leads to the deactivated notice`, page.url().includes("/photographer/deactivated"), page.url());
      }
      const [{ id: phId }] = await sql`select id from photographers where user_id = ${me.id}`;
      const pub = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select 1 from photographers where id = ${phId}`; });
      check("inactive: not visible to the public", pub.length === 0);
      continue;
    }
    await go("/photographer/portfolio");
    if (await videoForm().count()) {
      const before = (await videos()).join();
      await videoForm().locator("input:not([type=hidden])").first().fill("https://youtu.be/9bZkp7q19f0");
      const msg = await send(videoForm());
      check(`${status}: portfolio video change blocked`, (await videos()).join() === before, msg);
    }
    form = await addDialog("Standard");
    await fillNew(form, "3500", "3000", ["x"]);
    check(`${status}: savePackage create blocked`, /not authorized/i.test(await send(form)) && (await pkgs()).every((k) => k.id === pfPkg.id));
    await go("/photographer/dashboard");
    check(`${status}: dashboard shows status, no public link`, (await page.textContent("main")).toLowerCase().includes(status) && (await page.locator("a:has-text('View public profile')").count()) === 0);
    const [{ id: phId }] = await sql`select id from photographers where user_id = ${me.id}`; // anon cannot read user_id
    const pub = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select 1 from photographers where id = ${phId}`; });
    check(`${status}: not visible to the public`, pub.length === 0);
  }
  await sql`delete from packages where id = ${pfPkg.id}`;
  await setStatus("pending");
  form = await addDialog("Standard");
  await fillNew(form, "3500", "3000", ["x"]);
  await form.locator("button[type=submit]").click();
  check("pending: may create drafts (with banner)", (await poll(async () => (await pkgs()).filter((k) => k.level === "standard" && k.imgs === 1))).length === 1);
  const pubPk = await sql.begin(async (tx) => { await tx`set local role anon`; return tx`select 1 from packages where photographer_id = ${row.id}`; });
  check("pending: drafts not visible to the public", pubPk.length === 0);
  await go("/photographer/dashboard");
  check("pending: dashboard has no public link", (await page.locator("a:has-text('View public profile')").count()) === 0);
  await go("/photographer/services");
  await send(actBtn(tier("Standard"), "Delete"));

  // ---- Copy package: the banner file is duplicated before the write; a refused copy leaves no file behind ----
  form = await addDialog("Basic");
  await fillNew(form, "3000", "2500", ["copy source"]);
  await form.locator("button[type=submit]").click();
  await poll(async () => (await pkgs()).filter((k) => k.level === "basic" && k.imgs === 1));
  const src = (await pkgs()).find((k) => k.level === "basic");
  await sql`update packages set status = 'published' where id = ${src.id}`;
  const s3 = new S3Client({ region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
  const files = async () => ((await s3.send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET, Prefix: `packages/${src.photographer_id}/` }))).Contents ?? []).length;
  const openCopy = async () => { await go("/photographer/services"); await tier("Standard").locator("button:text-is('Copy')").click(); return page.locator("dialog[open] form").first(); };
  const before = await files();
  form = await openCopy();
  await form.locator("input[name=basePrice]").fill("3000"); // same as the source: refused
  await form.locator("input[name=offerPrice]").fill("2600");
  check("copy: unchanged price refused, no package, no file left", /differ/i.test(await send(form)) && (await pkgs()).length === 1 && (await files()) === before);
  form = await openCopy();
  await form.locator("input[name=basePrice]").fill("4000");
  await form.locator("input[name=offerPrice]").fill("3500");
  await form.locator("button[type=submit]").click();
  await poll(async () => (await pkgs()).filter((k) => k.level === "standard" && k.imgs === 1 && k.status !== "draft"));
  const copy = (await pkgs()).find((k) => k.level === "standard");
  const urls = await sql`select package_id, image_url from package_images where package_id in (${src.id}, ${copy?.id ?? src.id})`;
  check("copy: new package in review with its own banner file under its own id", copy?.status === "pending_review" && urls.length === 2 && urls[0].image_url !== urls[1].image_url && urls.some((u) => u.package_id === copy.id && u.image_url.includes(`/${copy.id}/`)) && (await files()) === before + 1, JSON.stringify({ copy: copy?.status, urls }));

  // ---- account settings ----
  await go("/photographer/settings");
  const pw = page.locator("form").filter({ has: page.locator("input[name=current]") });
  await pw.locator("input[name=current]").fill("wrong-password");
  await pw.locator("input[name=next]").fill("New-Password-456");
  await pw.locator("input[name=confirm]").fill("New-Password-456");
  check("changePassword: wrong current password rejected", /incorrect/i.test(await send(pw)));
  await pw.locator("input[name=current]").fill(password);
  await pw.locator("input[name=confirm]").fill("Mismatch-789");
  check("changePassword: mismatch rejected", /do not match/i.test(await send(pw)));
  await pw.locator("input[name=confirm]").fill("New-Password-456");
  check("changePassword: success", (await send(pw)) === "Password changed.");
  password = "New-Password-456";
  const relog = await (await fetch(APP + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "10.8.8.8", origin: APP }, body: JSON.stringify({ email, password, portal: "photographer" }) })).status;
  check("changePassword: new password logs in", relog === 200);
  await go("/photographer/settings");
  const em = page.locator("form").filter({ has: page.locator("input[name=email]") });
  await em.locator("input[name=email]").fill("not-an-email");
  await em.locator("input[name=email]").evaluate((el) => el.form.setAttribute("novalidate", ""));
  check("updateAccountEmail: invalid address rejected", /valid email/i.test(await send(em)));
  await em.locator("input[name=email]").fill(`new${tag}@example.test`);
  const emMsg = await send(em);
  check("updateAccountEmail: valid address accepted (confirmation required)", /confirm/i.test(emMsg), emMsg);
  await go("/photographer/settings");
  await page.locator("main button:text-is('Log out')").first().click();
  await page.waitForURL("**/photographer/login");
  check("logout: redirected to login", page.url().includes("/photographer/login"));
  await page.goto(APP + "/photographer/dashboard");
  check("logout: panel inaccessible afterwards", page.url().includes("/photographer/login"));
} catch (e) {
  console.error(e);
  results.push(false);
} finally {
  await browser.close();
  // Banners created through the real Add package dialog live in R2: remove every object under these photographers.
  for (const { id } of await sql`select id from photographers where user_id in ${sql(userIds)}`) {
    const keys = ((await s3.send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET, Prefix: `packages/${id}/` }))).Contents ?? []).map((o) => ({ Key: o.Key }));
    if (keys.length) await s3.send(new DeleteObjectsCommand({ Bucket: process.env.R2_BUCKET, Delete: { Objects: keys } }));
  }
  await sql.begin(async (tx) => {
    await tx`alter table photographers disable trigger cascade_photographer_deletion_trigger`;
    await tx`delete from photographers where user_id in ${tx(userIds)}`;
    await tx`alter table photographers enable trigger cascade_photographer_deletion_trigger`;
  }).catch((e) => console.log("cleanup:", e.message));
  for (const id of userIds) await fetch(`${API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: hdr });
  await sql.end();
  const bad = results.filter((r) => !r).length;
  console.log(bad ? `\n${bad} FAILED of ${results.length}` : `\nAll ${results.length} form-level checks passed (test data removed).`);
  process.exit(bad ? 1 : 0);
}
