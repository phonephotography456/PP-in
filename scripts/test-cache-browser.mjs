// Invalidation end to end, in a real browser, against a running production build and a DISPOSABLE local Supabase:
// a photographer edit must reach the public page at once; a failed edit must not touch the cache; the change must not
// need the whole site to be flushed. Restores the data it changes.
//   npm run build && npx next start -p 3100
//   APP_URL=http://localhost:3100 PW_DIR=<playwright-core> CHROME_PATH=<chrome> node scripts/test-cache-browser.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3100";
if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname)) throw new Error("Local Supabase only.");
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
const creds = JSON.parse(readFileSync("seed-credentials.local.json", "utf8"));
const [adminEmail, admin] = Object.entries(creds).find(([, v]) => v.role === "admin");

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : extra ? "  -> " + extra : ""}`); if (!ok) failed++; };

const [p] = await sql`select p.id, p.slug, p.business_name as name, p.phone, p.whatsapp, c.slug as city, s.slug as state from photographers p join cities c on c.id = p.city_id join states s on s.id = p.state_id where p.status = 'approved' and c.is_active and s.is_active order by p.slug limit 1`;
const [q] = await sql`select p.slug, p.business_name as name from photographers p where p.status = 'approved' and p.slug <> ${p.slug} order by p.slug limit 1`;
const page = (path) => fetch(APP + path).then((r) => r.text());
const profile = `/phone-photographers/p/${p.slug}`;
const city = `/phone-photographers/${p.state}/${p.city}`;
const MARK = `Cache Check ${Date.now().toString(36)}`;
const saved = p.name;
// Seed phones are formatted "+91 90000 00009"; the admin form wants 10 digits, so the test submits the digits and puts the original text back.
const digits = (v) => (v ?? "").replace(/\D/g, "").slice(-10);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.99.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } });
  const login = await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email: adminEmail, password: admin.password, portal: "admin" } });
  if (!login.ok()) throw new Error(`admin login ${login.status()}`);
  const adm = await ctx.newPage();
  adm.setDefaultTimeout(20000);
  const edit = async (name, email) => {
    await adm.goto(`${APP}/admin/photographers?view=${p.id}`, { waitUntil: "load" });
    await adm.locator("input[name=name]").fill(name);
    await adm.locator("input[name=phone]").fill(digits(p.phone));
    await adm.locator("input[name=whatsapp]").fill(digits(p.whatsapp));
    if (email !== undefined) await adm.locator("input[name=email]").fill(email);
    await adm.evaluate(() => document.querySelectorAll("form").forEach((f) => { f.noValidate = true; })); // let the server judge the bad email, not the browser
    await adm.locator('button[type=submit]:text-is("Save details")').click();
    await adm.waitForTimeout(2500);
    return (await adm.locator("p[role=alert], p[role=status]").allTextContents()).join(" ");
  };

  // 1. warm the caches
  const [pBefore, qBefore, cityBefore] = [await page(profile), await page(`/phone-photographers/p/${q.slug}`), await page(city)];
  check("profile, other profile and city listing render the current names", pBefore.includes(saved) && qBefore.includes(q.name) && cityBefore.includes(saved));

  // 2. a change made straight in the database (no app code, so no invalidation) is NOT visible: the page is served from cache
  await sql`update photographers set business_name = ${MARK + " DB"} where id = ${p.id}`;
  check("a database-only change is not visible yet (page is cached)", !(await page(profile)).includes(MARK));

  // 3. a FAILED admin save (invalid email) changes nothing and must not invalidate the cache
  const msg = await edit(MARK + " bad", "not-an-email");
  check("failed save shows an error", /valid email/i.test(msg), msg);
  check("failed save did not invalidate: profile still shows the cached page", !(await page(profile)).includes(MARK) && (await page(profile)).includes(saved));

  // 4. a SUCCESSFUL save shows on the profile and the city listing immediately
  const ok = await edit(MARK + " Saved", undefined);
  check("successful save reported", /saved/i.test(ok), ok);
  check("profile shows the new name at once", (await page(profile)).includes(`${MARK} Saved`));
  check("city listing shows the new name at once", (await page(city)).includes(`${MARK} Saved`));
  check("an unrelated profile is untouched", (await page(`/phone-photographers/p/${q.slug}`)).includes(q.name));

  // 5. restore through the app, so the public pages are refreshed too
  await edit(saved, undefined);
  check("original name restored on the public profile", (await page(profile)).includes(saved) && !(await page(profile)).includes(MARK));
} finally {
  await sql`update photographers set business_name = ${saved}, phone = ${p.phone}, whatsapp = ${p.whatsapp} where id = ${p.id}`;
  await browser.close();
  await sql.end();
}
console.log(failed ? `\n${failed} FAILED (name restored in the database; run an admin save to refresh the public cache)` : "\nall passed");
process.exit(failed ? 1 : 0);
