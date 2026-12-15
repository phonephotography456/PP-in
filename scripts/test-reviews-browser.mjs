// Review workflow end-to-end in a real browser against a running app (npm run build && npm start).
// Uses the first approved photographer service with published packages and no approved reviews.
// Creates temporary customer/admin users and deletes them (and their reviews) at the end.
//   PW_DIR=<path to playwright-core> node scripts/test-reviews-browser.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SHOTS = process.env.SHOTS_DIR;
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
const CONFIRMATION = "Thank you! Your review is now live. You can see it, and any reply from the photographer, under My reviews.";
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : "  -> " + extra}`); if (!ok) failed++; };

const tag = Date.now();
const password = "Review-Test-123";
const users = [];
const mkUser = async (role, name) => {
  const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email: `rv-${role}-${users.length}-${tag}@example.test`, password, email_confirm: true, app_metadata: { role }, user_metadata: { full_name: name } }) })).json();
  users.push(u);
  return u;
};

const [target] = await sql`select ph.slug, s.slug svc, s.name from photographers ph join packages pk on pk.photographer_id = ph.id join services s on s.id = pk.service_id
  where ph.status = 'approved' and pk.status = 'published'
    and not exists (select 1 from service_reviews r where r.photographer_id = ph.id and r.service_id = s.id and r.status = 'approved')
  group by ph.slug, s.slug, s.name having count(*) >= 2 limit 1`;
if (!target) { console.error("No approved photographer service with 2+ published packages and no approved reviews."); process.exit(1); }
const PAGE = `/phone-photographers/p/${target.slug}?service=${target.svc}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const newCtx = (n, opts = {}) => browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.9.${tag % 250}.${n}` }, ...opts });
/** Waits for the element (streamed sections arrive after `load`). */
const shows = (loc) => loc.first().waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
const login = async (ctx, u, portal) => (await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email: u.email, password, portal } })).ok();

try {
  const custA = await mkUser("customer", "Alice Reviewer");
  const custB = await mkUser("customer", "Bob Reviewer");
  const admin = await mkUser("admin", "Review Admin");

  // ---- anonymous visitor: empty state, sign-in prompt ----
  const anon = await newCtx(1);
  const ap = await anon.newPage();
  await ap.goto(APP + PAGE, { waitUntil: "load" });
  check("empty state shown with no reviews", await shows(ap.getByText("No reviews yet. Be the first to review this service.")));
  await ap.getByRole("button", { name: "Write a review" }).click();
  check("anonymous visitor is asked to sign in", await shows(ap.getByRole("dialog", { name: "Sign in to write a review" })));

  // ---- customer A: server-side rating validation, then submit with rating only ----
  const ca = await newCtx(2);
  check("customer A logs in", await login(ca, custA, "customer"));
  const pa = await ca.newPage();
  await pa.goto(APP + PAGE, { waitUntil: "load" });
  await pa.getByRole("button", { name: "Write a review" }).click();
  const dlg = pa.getByRole("dialog", { name: "Write a review" });
  await dlg.locator("select[name=packageId]").selectOption({ index: 1 });
  // Bypass the browser's `required` check so the server action's validation is what answers.
  await dlg.locator("input[name=rating]").evaluateAll((els) => els.forEach((e) => e.removeAttribute("required")));
  await dlg.getByRole("button", { name: "Submit review" }).click();
  await dlg.getByRole("alert").waitFor();
  check("server rejects a review without rating", (await dlg.getByRole("alert").textContent()) === "Choose a rating from 1 to 5 stars.");
  check("chosen package kept after server error", (await dlg.locator("select[name=packageId]").inputValue()) !== "");
  await dlg.locator("label", { hasText: "4 stars" }).click();
  await dlg.getByRole("button", { name: "Submit review" }).click();
  await dlg.getByRole("status").waitFor();
  check("confirmation message shown (title + text left empty)", (await dlg.getByRole("status").textContent()) === CONFIRMATION);
  const [rowA] = await sql`select status, title, review_text, rating, reviewer_name from service_reviews where reviewer_user_id = ${custA.id}`;
  check("published straight away (0049), title/text null", rowA?.status === "approved" && rowA.title === null && rowA.review_text === null && rowA.rating === 4, JSON.stringify(rowA));

  // The app recomputes ranks right after the response (0058); runs start at most 30 s apart (0059), so the app waits and
  // retries itself, and the database job is the fallback. Waiting behaviour is covered by scripts/test-rank-app.mjs.
  let queued = -1;
  for (let i = 0; i < 160 && queued !== 0; i++) { await new Promise((r) => setTimeout(r, 250)); queued = (await sql`select count(*)::int n from app_private.rank_queue`)[0].n; }
  check("rank queue drained within the 30 s interval after the review was submitted", queued === 0, String(queued));

  await pa.goto(APP + PAGE, { waitUntil: "load" });
  check("customer sees own review on the public page", await shows(pa.getByText("Alice Reviewer")));
  await pa.getByRole("button", { name: "Write a review" }).click();
  check("customer is told which package they reviewed", await shows(pa.getByRole("dialog", { name: "Write a review" }).getByText(/You reviewed/)));

  // ---- customer B: review with title + text ----
  const cb = await newCtx(3);
  check("customer B logs in", await login(cb, custB, "customer"));
  const pb = await cb.newPage();
  await pb.goto(APP + PAGE, { waitUntil: "load" });
  await pb.getByRole("button", { name: "Write a review" }).click();
  const dlgB = pb.getByRole("dialog", { name: "Write a review" });
  await dlgB.locator("select[name=packageId]").selectOption({ index: 2 });
  await dlgB.locator("label", { hasText: "2 stars" }).click();
  await dlgB.locator("input[name=title]").fill(`Removed title ${tag}`);
  await dlgB.locator("textarea[name=text]").fill("Removed body text");
  await dlgB.getByRole("button", { name: "Submit review" }).click();
  await dlgB.getByRole("status").waitFor();
  check("customer B submission confirmed", (await dlgB.getByRole("status").textContent()) === CONFIRMATION);
  await ap.goto(APP + PAGE, { waitUntil: "load" });
  let body = (await ap.locator("body").textContent()) ?? "";
  check("public page shows both, average 3.0 of 2", body.includes("Alice Reviewer") && body.includes("Bob Reviewer") && body.includes("3.0") && body.includes("(2 reviews)"));

  // ---- non-admins cannot reach the admin review list ----
  const anonAdmin = await ap.goto(APP + "/admin/photographers?tab=reviews", { waitUntil: "load" });
  check("anonymous visitor cannot open admin reviews", !ap.url().includes("/admin/photographers"), ap.url() + " " + anonAdmin?.status());
  await pa.goto(APP + "/admin/photographers?tab=reviews&rstatus=all", { waitUntil: "load" });
  check("customer cannot open admin reviews", !pa.url().includes("/admin/photographers"), pa.url());

  // ---- admin: sees the details, deletes a review ----
  const cad = await newCtx(4);
  check("admin logs in", await login(cad, admin, "admin"));
  const pd = await cad.newPage();
  pd.on("dialog", (x) => x.accept());
  await pd.goto(APP + "/admin/photographers?tab=reviews&rstatus=all", { waitUntil: "load" });
  const cardA = pd.locator(".card", { hasText: custA.email });
  const cardB = pd.locator(".card", { hasText: custB.email });
  const textA = (await cardA.textContent()) ?? "";
  check("admin card shows customer, photographer, package", textA.includes("Alice Reviewer") && textA.includes(target.name) && textA.includes("Basic package") && textA.includes("No written review."), textA);
  check("admin card shows rating", (await cardA.locator("[aria-label='4 out of 5']").count()) === 1);
  const textB = (await cardB.textContent()) ?? "";
  check("admin card shows title + description", textB.includes(`Removed title ${tag}`) && textB.includes("Removed body text"), textB);
  await cardB.getByRole("button", { name: "Delete" }).click();
  await pd.waitForFunction((e) => ![...document.querySelectorAll(".card")].some((c) => c.textContent.includes(e)), custB.email);
  check("DB: deleted review is gone", (await sql`select 1 from service_reviews where reviewer_user_id = ${custB.id}`).length === 0);

  // ---- public page: what is left ----
  await ap.goto(APP + PAGE, { waitUntil: "load" });
  body = (await ap.locator("body").textContent()) ?? "";
  check("public shows the remaining review only", body.includes("Alice Reviewer") && !body.includes("Bob Reviewer") && !body.includes(`Removed title ${tag}`));
  check("average 4.0 (1 review)", body.includes("4.0") && body.includes("(1 review)"));

  // ---- responsive: no horizontal overflow ----
  for (const [w, h] of [[375, 812], [768, 1024], [1280, 900]]) {
    for (const [pg, path, name] of [[ap, PAGE, "public"], [pd, "/admin/photographers?tab=reviews&rstatus=all", "admin"]]) {
      await pg.setViewportSize({ width: w, height: h });
      await pg.goto(APP + path, { waitUntil: "load" });
      const over = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`${name} reviews at ${w}px: no horizontal overflow`, over <= 0, `overflow ${over}px`);
      if (SHOTS) {
        if (name === "public") await pg.locator("section[aria-labelledby^=reviews-]").screenshot({ path: `${SHOTS}/${name}-${w}.png` });
        else await pg.screenshot({ path: `${SHOTS}/${name}-${w}.png`, fullPage: true });
      }
    }
  }
  await ap.setViewportSize({ width: 375, height: 812 });
  await pa.setViewportSize({ width: 375, height: 812 });
  await pa.goto(APP + PAGE, { waitUntil: "load" });
  await pa.getByRole("button", { name: "Write a review" }).click();
  const dlgBox = await pa.getByRole("dialog", { name: "Write a review" }).boundingBox();
  check("review dialog fits 375px viewport", !!dlgBox && dlgBox.x >= 0 && dlgBox.x + dlgBox.width <= 375, JSON.stringify(dlgBox));
  if (SHOTS) await pa.screenshot({ path: `${SHOTS}/dialog-375.png` });

  // ---- admin Reviews opens on All ----
  await pd.goto(APP + "/admin/photographers?tab=reviews", { waitUntil: "load" });
  check("admin Reviews defaults to All and lists published reviews", (await pd.locator("select[name=rstatus]").inputValue()) === "all" && (await pd.locator(".card", { hasText: custA.email }).count()) === 1);

  // ---- load more: 50 newest first, then 20 per request, every review once ----
  const [ids] = await sql`select ph.id ph, s.id svc, c.id extra from photographers ph, services s, lateral (select gen_random_uuid() id) c where ph.slug = ${target.slug} and s.slug = ${target.svc}`;
  // Equal timestamps in blocks of 7 put ties on the page boundaries: the id tiebreak must neither skip nor repeat.
  const bulk = await sql`insert into service_reviews (photographer_id, service_id, reviewer_user_id, rating, review_text, status, submitted_at)
    select ${ids.ph}, ${ids.svc}, gen_random_uuid(), 5, 'bulk-' || ${String(tag)} || '-' || i, 'approved', now() - interval '1 day' - (i / 7) * interval '1 minute' from generate_series(1, 75) i returning id`;
  try {
    // Any app write on this photographer expires the cached page, so the directly inserted rows become visible.
    await pd.goto(APP + "/admin/photographers?tab=reviews&rstatus=all", { waitUntil: "load" });
    await pd.locator(".card", { hasText: `bulk-${tag}-1` }).first().getByRole("button", { name: "Delete" }).click();
    for (let i = 0; i < 20 && (await sql`select count(*)::int n from service_reviews where id in ${sql(bulk.map((r) => r.id))}`)[0].n !== 74; i++) await pd.waitForTimeout(250);
    await ap.goto(APP + PAGE, { waitUntil: "load" });
    const section = ap.locator("section[aria-labelledby^=reviews-]");
    const items = section.locator("ul > li");
    await shows(items);
    check("first view shows the 50 newest of 75", (await items.count()) === 50 && (await section.textContent()).includes("Showing 50 of 75 reviews."), String(await items.count()));
    const more = section.getByRole("button", { name: "Load more reviews" });
    await more.click();
    await items.nth(69).waitFor();
    check("one click adds 20", (await items.count()) === 70);
    await more.click();
    await items.nth(74).waitFor();
    const texts = await items.allTextContents();
    check("all 75 reachable, each once, button gone", texts.length === 75 && new Set(texts.map((t) => t.match(new RegExp(`bulk-${tag}-\\d+`))?.[0] ?? t)).size === 75 && (await more.count()) === 0, String(texts.length));
  } finally {
    await sql`delete from service_reviews where id in ${sql(bulk.map((r) => r.id))}`;
  }

  // ---- admin deletes the last review: public page drops it at once (cache invalidated) ----
  await pd.goto(APP + "/admin/photographers?tab=reviews&rstatus=all", { waitUntil: "load" });
  await pd.locator(".card", { hasText: custA.email }).getByRole("button", { name: "Delete" }).click();
  await pd.waitForFunction((e) => ![...document.querySelectorAll(".card")].some((c) => c.textContent.includes(e)), custA.email);
  await ap.goto(APP + PAGE, { waitUntil: "load" });
  check("deleting the review removes it publicly; empty state returns", await shows(ap.getByText("No reviews yet. Be the first to review this service.")));
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await browser.close();
  const ids = users.map((u) => u.id).filter(Boolean);
  if (ids.length) await sql`delete from service_reviews where reviewer_user_id in ${sql(ids)}`;
  for (const u of users) if (u.id) await fetch(`${API}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: hdr });
  await sql.end();
}
if (SHOTS && !fs.existsSync(SHOTS)) console.log("(screenshots dir missing)");
console.log(failed ? `\n${failed} FAILED` : "\nAll browser checks passed (test users and their reviews deleted).");
process.exit(failed ? 1 : 0);
