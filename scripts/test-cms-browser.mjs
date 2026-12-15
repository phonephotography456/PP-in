// Phase 10 CMS end-to-end in a real browser against a running app (npm run build && npm start).
// Creates a temporary admin, a temporary service + approved photographer with published packages (so landing page
// results are fully known), drives the admin UI, checks the public pages as a visitor, and deletes everything at the end.
//   PW_DIR=<path to playwright-core> APP_URL=http://localhost:3000 node scripts/test-cms-browser.mjs
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR ?? "playwright-core");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SHOTS = process.env.SHOTS_DIR;
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
const hdr = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : "  -> " + extra}`); if (!ok) failed++; };

const tag = Date.now().toString(36);
const password = "Cms-Test-12345";
const users = [];
const mkUser = async (role) => {
  const u = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: hdr, body: JSON.stringify({ email: `cms-${role}-${tag}@example.test`, password, email_confirm: true, app_metadata: { role } }) })).json();
  users.push(u);
  return u;
};

const POST_SLUG = `cms-e2e-${tag}`;
const LP_SLUG = `cms-lp-${tag}`;
const MARKDOWN = `# Guide title\n\n## Why a smartphone photographer\n\nPhones are **light** and *discreet*. Read [our search](https://phonephotography.in/search).\n\n- Natural light\n- Quick edits\n\n1. Book\n2. Shoot\n\n> Golden hour tip\n\n| Package | Price |\n|---|---|\n| Basic | ₹5,000 |\n\n---\n\nLast paragraph.`;
// What ChatGPT puts on the clipboard when its answer is selected and copied (plus hostile extras).
const CHATGPT_HTML = `<h3>Rich heading</h3><p>Rich <strong>bold</strong> and <em>italic</em> with <a href="https://example.com/x" target="_new" onclick="window.__xss=1">a link</a>.</p><ul><li><p>Rich item</p></li></ul><table><thead><tr><th>Col A</th><th>Col B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><p><a href="javascript:window.__xss=2">bad link</a></p><script>window.__xss=3</script><img src="https://evil.test/x.png" onerror="window.__xss=4">`;

const fx = {};
let browser;
try {
  // ---------- fixtures ----------
  const admin = await mkUser("admin");
  const photUser = await mkUser("photographer");
  const [place] = await sql`select st.id state_id, st.slug state, c.id city_id, c.slug city from cities c join states st on st.id = c.state_id
    where c.is_active and st.is_active and exists (select 1 from photographers p where p.city_id = c.id and p.status = 'approved') limit 1`;
  const [phone] = await sql`select m.id model_id, b.id brand_id from smartphone_models m join smartphone_brands b on b.id = m.brand_id where m.status = 'active' and b.status = 'active' limit 1`;
  if (!place || !phone) throw new Error("Needs an active city with an approved photographer and an active smartphone model (run seed:dev).");
  [fx.svc] = await sql`insert into services (name, slug) values (${"CMS E2E " + tag}, ${"cms-e2e-svc-" + tag}) returning id, slug`;
  [fx.ph] = await sql`insert into photographers (user_id, business_name, slug, status, email, phone, state_id, city_id)
    values (${photUser.id}, ${"CMS E2E Studio " + tag}, ${"cms-e2e-studio-" + tag}, 'approved', ${"cms-ph-" + tag + "@example.test"}, '+919000000000', ${place.state_id}, ${place.city_id}) returning id`;
  await sql`insert into photographer_services (photographer_id, service_id) values (${fx.ph.id}, ${fx.svc.id})`;
  await sql`insert into photographer_phones (photographer_id, model_id) values (${fx.ph.id}, ${phone.model_id})`;
  const pkg = async (level, offer) => {
    const [r] = await sql`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price, inclusions, status)
      values (${fx.ph.id}, ${fx.svc.id}, ${level}, ${"CMS " + level + " " + tag}, ${offer}, ${offer + 1000}, ${offer}, 'x', 'draft') returning id`;
    await sql`insert into package_images (package_id, image_url) values (${r.id}, 'https://example.invalid/cms.webp')`;
    await sql`update packages set status = 'published' where id = ${r.id}`;
    return r.id;
  };
  fx.p1 = await pkg("basic", 3000);
  fx.p2 = await pkg("standard", 12000);

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const anonCtx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.7.${parseInt(tag, 36) % 250}.1` } });
  const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `10.7.${parseInt(tag, 36) % 250}.2` } });
  const anon = await anonCtx.newPage();
  const page = await ctx.newPage();
  const status = async (path) => (await anonCtx.request.get(APP + path, { maxRedirects: 0 })).status();
  const html = async (path) => (await anonCtx.request.get(APP + path)).text();
  const robots = (h) => h.match(/<meta name="robots" content="([^"]+)"/)?.[1] ?? "";
  const sitemap = () => html("/sitemap.xml");
  // A production server keeps "does this route exist" for 60 s (proxy.ts), so a publish / unpublish shows as a real
  // 200 / 404 only after that. Set MEMO_MS=0 against `next dev`, which does not keep it.
  const memo = (ms = 61_000) => page.waitForTimeout(Number(process.env.MEMO_MS ?? ms));
  const STUDIO = `CMS E2E Studio ${tag}`;
  /** "N packages" counter above a package grid (React splits the text with <!-- --> markers). */
  const shown = (h) => Number(h.match(/>(\d+)(?:<!-- -->)?\s?(?:<!-- -->)?packages?<\/p>/)?.[1] ?? 0);

  // ---------- authorization ----------
  const anonAdmin = await anonCtx.request.get(APP + "/admin/blog", { maxRedirects: 0 });
  check("visitor is redirected away from /admin/blog", [302, 303, 307, 308].includes(anonAdmin.status()) && /\/login/.test(anonAdmin.headers().location ?? ""), String(anonAdmin.status()));
  const upAnon = await anonCtx.request.post(APP + "/api/admin/uploads", { headers: { origin: APP }, multipart: { file: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  check("visitor cannot upload CMS images", [401, 403].includes(upAnon.status()), String(upAnon.status()));
  const login = await ctx.request.post(APP + "/api/auth/login", { headers: { origin: APP }, data: { email: admin.email, password, portal: "admin" } });
  check("admin logs in", login.ok(), String(login.status()));
  const upAdmin = await ctx.request.post(APP + "/api/admin/uploads", { headers: { origin: APP }, multipart: { file: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  check("admin upload reaches the existing R2 route (415 bad image / 503 R2 not configured)", [415, 503].includes(upAdmin.status()), String(upAdmin.status()));

  const editor = page.locator(".ProseMirror");
  const paste = (h, text) => page.evaluate(({ h, text }) => {
    const dt = new DataTransfer();
    if (h) dt.setData("text/html", h);
    dt.setData("text/plain", text);
    document.querySelector(".ProseMirror").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { h, text });
  /** Submits the form and waits for the server action (and its refreshed page data) to finish. */
  const save = async () => {
    const done = page.waitForResponse((r) => r.request().method() === "POST" && r.url().startsWith(APP), { timeout: 20_000 });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await done.catch(() => {});
    await page.getByRole("button", { name: "Save", exact: true }).waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(300);
  };

  // ---------- blog: create draft with pasted content ----------
  await page.goto(APP + "/admin/blog/new", { waitUntil: "load" });
  await page.fill("input[name=title]", `CMS E2E Post ${tag}`);
  await page.fill("input[name=slug]", POST_SLUG);
  await page.fill("textarea[name=excerpt]", "Excerpt for the E2E post.");
  await editor.click();
  await paste("", MARKDOWN); // ChatGPT copy button: Markdown as plain text
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await paste(CHATGPT_HTML, "Rich heading Rich bold and italic"); // selecting + copying a ChatGPT answer: rich HTML
  // toolbar formatting
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Toolbar heading");
  await page.selectOption("select[aria-label='Text style']", "h4");
  await page.getByRole("button", { name: "Align center" }).click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+b");
  await page.keyboard.type("boldtyped");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Control+u");
  await page.keyboard.type(" undertyped");
  await page.keyboard.press("Control+u");
  await page.getByRole("button", { name: "Horizontal separator" }).click();
  await page.getByRole("button", { name: "Insert table" }).click();
  check("no script ran while pasting", (await page.evaluate(() => window.__xss)) === undefined);
  await save();
  await page.waitForURL(/\/admin\/blog\/[0-9a-f-]{36}$/, { timeout: 15_000 }).catch(() => {});
  const [post] = await sql`select id, content, status from blog_posts where slug = ${POST_SLUG}`;
  check("draft post saved and editor redirected to it", !!post && post.status === "draft" && page.url().endsWith(post?.id), page.url());
  // Walk the stored JSON (jsonb reorders object keys, so no string matching on it).
  const nodes = [];
  const walk = (n) => { nodes.push(n); (n.content ?? []).forEach(walk); };
  walk(post?.content ?? {});
  const doc = JSON.stringify(post?.content ?? {});
  const textOf = (n) => (n.text ?? "") + (n.content ?? []).map(textOf).join("");
  const heading = (level, text) => nodes.some((n) => n.type === "heading" && n.attrs?.level === level && textOf(n).includes(text));
  const marked = (text, mark) => nodes.some((n) => n.type === "text" && n.text === text && n.marks?.some((m) => m.type === mark));
  const link = (href) => nodes.some((n) => n.marks?.some((m) => m.type === "link" && m.attrs.href === href));
  const typeIn = (t) => nodes.some((n) => n.type === t);
  check("markdown paste: H1 + H2", heading(1, "Guide title") && heading(2, "Why a smartphone photographer"));
  check("markdown paste: bold, italic, link", marked("light", "bold") && marked("discreet", "italic") && link("https://phonephotography.in/search"));
  check("markdown paste: bullet + numbered list, quote, table, separator", ["bulletList", "orderedList", "blockquote", "table", "horizontalRule"].every(typeIn));
  check("rich paste: H3, bold, italic, link, list, table header", heading(3, "Rich heading") && marked("bold", "bold") && marked("italic", "italic") && link("https://example.com/x") && nodes.some((n) => n.type === "tableHeader" && textOf(n) === "Col A"),
    JSON.stringify([heading(3, "Rich heading"), marked("bold", "bold"), marked("italic", "italic"), link("https://example.com/x"), nodes.some((n) => n.type === "tableHeader" && textOf(n) === "Col A")]) + doc.slice(doc.indexOf("Rich") - 200, doc.indexOf("Rich") + 600));
  check("rich paste: script, event handlers, javascript: link and foreign image dropped", !/script|onclick|onerror|javascript:|evil\.test|__xss/i.test(doc) && doc.includes('"bad link"'));
  check("toolbar: H4 + centre alignment", nodes.some((n) => n.type === "heading" && n.attrs?.level === 4 && n.attrs?.textAlign === "center" && textOf(n) === "Toolbar heading"));
  check("toolbar: bold + underline typing", marked("boldtyped", "bold") && marked(" undertyped", "underline"));

  // ---------- blog: draft privacy + preview ----------
  check("draft post is 404 for visitors", (await status(`/blog/${POST_SLUG}`)) === 404);
  check("draft post not on /blog", !(await html("/blog")).includes(POST_SLUG));
  check("draft post not in sitemap", !(await sitemap()).includes(POST_SLUG));
  await page.goto(`${APP}/admin/blog/${post.id}/preview`, { waitUntil: "load" });
  const shows = (loc) => loc.first().waitFor({ state: "visible", timeout: 10_000 }).then(() => true, () => false);
  check("admin preview renders the draft", await shows(page.locator("article h2", { hasText: "Why a smartphone photographer" })) && await shows(page.locator("article table th", { hasText: "Col A" })));
  const previewAnon = await anonCtx.request.get(`${APP}/admin/blog/${post.id}/preview`, { maxRedirects: 0 });
  check("preview URL is admin-only", previewAnon.status() >= 300 && previewAnon.status() < 400, String(previewAnon.status()));

  // ---------- blog: publish ----------
  await page.goto(`${APP}/admin/blog/${post.id}`, { waitUntil: "load" });
  await page.selectOption("select[name=status]", "published");
  await save();
  await memo(10_500); // a remembered 404 (the draft probe above) lasts at most 10 s
  check("published post is public", (await status(`/blog/${POST_SLUG}`)) === 200);
  const pubHtml = await html(`/blog/${POST_SLUG}`);
  check("public post renders structure", /<h2[^>]*>Why a smartphone photographer<\/h2>/.test(pubHtml) && pubHtml.includes("<strong>light</strong>") && pubHtml.includes("<th>") && pubHtml.includes('href="https://example.com/x"'));
  check("public post has no script / handler from content", !/__xss|onerror|javascript:/.test(pubHtml));
  check("public post indexable + canonical", robots(pubHtml).startsWith("index") && pubHtml.includes(`rel="canonical" href="`) && pubHtml.includes(`/blog/${POST_SLUG}"`));
  check("published post listed on /blog", (await html("/blog")).includes(`/blog/${POST_SLUG}`));
  const sm1 = await sitemap();
  check("published post + /blog in sitemap", sm1.includes(`/blog/${POST_SLUG}</loc>`) && /\/blog<\/loc>/.test(sm1));

  // noindex
  await page.locator("input[name=isIndexable]").uncheck();
  await save();
  check("noindex post: robots meta noindex", robots(await html(`/blog/${POST_SLUG}`)).startsWith("noindex"));
  check("noindex post removed from sitemap", !(await sitemap()).includes(POST_SLUG));
  const [afterNoindex] = await sql`select status, is_indexable from blog_posts where slug = ${POST_SLUG}`;
  check("saving again keeps the post published (form keeps saved values)", afterNoindex?.status === "published" && afterNoindex?.is_indexable === false, JSON.stringify(afterNoindex));

  // duplicate slug
  await page.goto(APP + "/admin/blog/new", { waitUntil: "load" });
  await page.fill("input[name=title]", "Duplicate");
  await page.fill("input[name=slug]", POST_SLUG);
  await save();
  check("duplicate blog slug blocked with a message", await page.getByText("That name or slug already exists.").isVisible());

  // unpublish + delete from the list
  await page.goto(APP + "/admin/blog", { waitUntil: "load" });
  const row = page.locator("tr", { hasText: `CMS E2E Post ${tag}` });
  await row.getByRole("button", { name: "Unpublish" }).click();
  await row.getByRole("button", { name: "Publish", exact: true }).waitFor({ timeout: 10_000 }).catch(() => {});
  await memo();
  check("unpublished post is 404 again", (await status(`/blog/${POST_SLUG}`)) === 404);
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await row.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  check("post deleted", (await sql`select 1 from blog_posts where slug = ${POST_SLUG}`).length === 0);

  // ---------- landing page ----------
  await page.goto(APP + "/admin/landing-pages/new", { waitUntil: "load" });
  await page.fill("input[name=name]", `CMS LP ${tag}`);
  await page.fill("input[name=slug]", "search");
  await save();
  check("reserved slug (/search) blocked", await page.getByText("is already a page of this site").isVisible());
  await page.fill("input[name=slug]", LP_SLUG);
  await page.fill("input[name=bannerHeading]", `Best CMS photographers ${tag}`);
  await page.fill("input[name=bannerSubtitle]", "Subtitle from the CMS");
  await page.selectOption("select[name=serviceId]", fx.svc.id);
  await page.selectOption("select[name=stateId]", place.state_id);
  await page.selectOption("select[name=cityId]", place.city_id);
  await page.selectOption("select[name=brandId]", phone.brand_id);
  await page.selectOption("select[name=modelId]", phone.model_id);
  await page.fill("input[name=minPrice]", "1000");
  await page.fill("input[name=maxPrice]", "20000");
  await editor.click();
  await paste("", "## About these photographers\n\nWritten **content** below the listings.");
  await page.selectOption("select[name=status]", "published");
  await save();
  await page.waitForURL(/\/admin\/landing-pages\/[0-9a-f-]{36}$/, { timeout: 15_000 }).catch(() => {});
  const [lp] = await sql`select id, service_id, city_id, model_id, min_price, max_price from landing_pages where slug = ${LP_SLUG}`;
  check("landing page saved with filters", !!lp && lp.service_id === fx.svc.id && lp.city_id === place.city_id && lp.model_id === phone.model_id && Number(lp.min_price) === 1000);
  const lpEditUrl = page.url();

  const lpHtml = await html(`/${LP_SLUG}`);
  check("published landing page is public", (await status(`/${LP_SLUG}`)) === 200);
  check("dynamic results: both matching packages shown", shown(lpHtml) === 2 && lpHtml.includes("₹3,000") && lpHtml.includes("₹12,000"), String(shown(lpHtml)));
  check("landing page indexable with canonical", robots(lpHtml).startsWith("index") && lpHtml.includes(`/${LP_SLUG}"`));
  check("landing page in sitemap", (await sitemap()).includes(`/${LP_SLUG}</loc>`));
  await anon.goto(`${APP}/${LP_SLUG}`, { waitUntil: "load" });
  // Rendered order (the listings stream in later, so the raw HTML order differs from what the visitor sees).
  await anon.getByText("₹3,000").first().waitFor({ timeout: 10_000 }).catch(() => {});
  const order = await anon.evaluate((studio) => {
    const y = (el) => (el ? el.getBoundingClientRect().top + window.scrollY : -1);
    const card = [...document.querySelectorAll("a, p, h3, span")].find((e) => e.textContent?.trim() === studio);
    return [y(document.querySelector("h1")), y(document.querySelector("form select[name=service]")), y(card), y([...document.querySelectorAll(".rich h2")].find((e) => e.textContent?.includes("About these photographers")))];
  }, STUDIO);
  check("layout order: banner → filters → listings → written content", order.every((v) => v >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], order.join(","));
  const vals = await anon.evaluate(() => Object.fromEntries(["service", "state", "city", "phone", "price"].map((n) => [n, document.querySelector(`form select[name=${n}]`)?.value])));
  check("filters pre-filled from the page config", vals.service === fx.svc.slug && vals.state === place.state && vals.city === place.city && vals.phone === phone.model_id && vals.price === "lp", JSON.stringify(vals));
  await anon.locator("form select[name=phone]").selectOption("");
  await anon.locator("form button[type=submit]").click();
  await anon.waitForURL(new RegExp(`/${LP_SLUG}\\?`), { timeout: 10_000 }).catch(() => {});
  const adjusted = await anon.content();
  check("visitor can adjust filters on the same URL", anon.url().startsWith(`${APP}/${LP_SLUG}?`) && shown(adjusted) === 2, anon.url());
  // Asked of the server: after an in-browser navigation the DOM still holds the old meta until the streamed one arrives.
  const served = await html(anon.url().slice(APP.length));
  check("adjusted view is noindex, canonical stays the landing URL", robots(served).startsWith("noindex") && new RegExp(`rel="canonical" href="[^"]*/${LP_SLUG}"`).test(served), `served=${robots(served)} dom=${robots(adjusted)}`);

  // Saving one page expires only that page. These edits go straight to the database, so use the one admin save that
  // expires every public page (category limits, saved unchanged).
  const flush = async () => { await page.goto(APP + "/admin/categorisation", { waitUntil: "load" }); await page.getByRole("button", { name: "Save limits" }).click(); await page.waitForTimeout(1500); };
  // price change: package 2 now above the page's max price
  await sql`update packages set offer_price = 25000, base_price = 26000, price = 25000 where id = ${fx.p2}`;
  await flush();
  const afterPrice = await html(`/${LP_SLUG}`);
  check("price change moves a package out of the budget", shown(afterPrice) === 1 && !afterPrice.includes("₹25,000"), String(shown(afterPrice)));
  // unpublish package 1 through the admin packages page
  await page.goto(`${APP}/admin/packages?photographer=${fx.ph.id}&status=published`, { waitUntil: "load" });
  await page.locator("tr", { hasText: `CMS basic ${tag}` }).getByRole("button", { name: "Unpublish" }).click();
  await page.waitForTimeout(1500);
  const empty = await html(`/${LP_SLUG}`);
  check("unpublished package disappears; empty page shows no fabricated cards", shown(empty) === 0 && !empty.includes(STUDIO) && empty.includes("No packages match these filters"));
  check("empty landing page is noindex", robots(empty).startsWith("noindex"));
  check("empty landing page removed from sitemap", !(await sitemap()).includes(LP_SLUG));
  // republish, then photographer loses approval
  await sql`update packages set status = 'published' where id = ${fx.p1}`;
  await flush();
  check("re-published package is back", shown(await html(`/${LP_SLUG}`)) === 1);
  await sql`update photographers set status = 'inactive' where id = ${fx.ph.id}`;
  await flush();
  check("photographer no longer approved => no results", !(await html(`/${LP_SLUG}`)).includes(STUDIO));
  await sql`update photographers set status = 'approved' where id = ${fx.ph.id}`;
  await flush();

  // layouts
  for (const [w, h] of [[375, 812], [768, 1024], [1280, 900]]) {
    await anon.setViewportSize({ width: w, height: h });
    for (const path of [`/${LP_SLUG}`, "/blog"]) {
      await anon.goto(APP + path, { waitUntil: "load" });
      const overflow = await anon.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(`no horizontal scroll at ${w}px on ${path.startsWith("/cms") ? "landing page" : path}`, overflow <= 0, `${overflow}px`);
      if (SHOTS) await anon.screenshot({ path: `${SHOTS}/cms-${path === "/blog" ? "blog" : "landing"}-${w}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(lpEditUrl, { waitUntil: "load" });
  check("admin editor usable on mobile (no page overflow)", (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cms-admin-editor-375.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // draft privacy + delete
  await page.goto(APP + "/admin/landing-pages", { waitUntil: "load" });
  const lpRow = page.locator("tr", { hasText: `CMS LP ${tag}` });
  await lpRow.getByRole("button", { name: "Unpublish" }).click();
  await lpRow.getByRole("button", { name: "Publish", exact: true }).waitFor({ timeout: 10_000 }).catch(() => {});
  await memo();
  check("draft landing page is 404 for visitors", (await status(`/${LP_SLUG}`)) === 404);
  await page.goto(`${APP}/admin/landing-pages/${lp.id}/preview`, { waitUntil: "load" });
  // The preview content streams in after "load"; isVisible() does not wait, so wait for it explicitly.
  check("admin can preview the draft landing page", await page.getByText(`Best CMS photographers ${tag}`).waitFor({ timeout: 10_000 }).then(() => true, () => false));
  await page.goto(APP + "/admin/landing-pages", { waitUntil: "load" });
  page.once("dialog", (d) => d.accept());
  await page.locator("tr", { hasText: `CMS LP ${tag}` }).getByRole("button", { name: "Delete" }).click();
  await page.locator("tr", { hasText: `CMS LP ${tag}` }).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  check("landing page deleted", (await sql`select 1 from landing_pages where slug = ${LP_SLUG}`).length === 0);
  check("unknown top-level slug is a real 404", (await status(`/no-such-page-${tag}`)) === 404);
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await browser?.close();
  try {
    await sql`delete from blog_posts where slug like ${"cms-e2e-" + tag + "%"}`;
    await sql`delete from landing_pages where slug like ${"cms-lp-" + tag + "%"}`;
    // Deleting a photographer (cascades to packages, images, phones) is allowed for admins only.
    const adminId = users.find((u) => u?.app_metadata?.role === "admin")?.id;
    if (fx.ph && adminId) await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: adminId, role: "authenticated" })}, true)`;
      await tx`delete from photographers where id = ${fx.ph.id}`;
    });
    if (fx.svc) await sql`delete from services where id = ${fx.svc.id}`;
  } catch (e) {
    console.error("cleanup failed", e.message);
    failed++;
  }
  for (const u of users) if (u?.id) await fetch(`${API}/auth/v1/admin/users/${u.id}`, { method: "DELETE", headers: hdr });
  await sql.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll CMS browser checks passed");
process.exit(failed ? 1 : 0);
