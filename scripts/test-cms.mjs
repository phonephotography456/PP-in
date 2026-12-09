// Phase 10 CMS checks without a running app:
//  1. Rich-text whitelist (sanitizeDoc), Markdown paste conversion and paste detection (src/lib/rich-text.ts, rich-paste.ts).
//  2. Reserved landing slugs cover every top-level app route.
//  3. Database rules for blog_posts / landing_pages as anon, customer and admin: RLS, grants, slug rules,
//     filter integrity triggers, master-data delete protection. One transaction, always rolled back.
//   node scripts/test-cms.mjs
import fs from "node:fs";
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? " – " + extra : ""}`); if (!ok) failed++; };

// ---------- 1. Rich text ----------
const R2 = "https://img.example.test";
process.env.R2_PUBLIC_URL = R2;
const rt = { ...(await import("../src/lib/rich-text.ts")), ...(await import("../src/lib/rich-paste.ts")) };
const IMG = `${R2}/banners/11111111-1111-1111-1111-111111111111.webp`;

const dirty = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 9, textAlign: "center", onclick: "x" }, content: [{ type: "text", text: "Title" }] },
    { type: "script", content: [{ type: "text", text: "alert(1)" }] },
    { type: "paragraph", attrs: { style: "color:red" }, content: [
      { type: "text", text: "bad", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "bold" }] },
      { type: "text", text: "good", marks: [{ type: "link", attrs: { href: "https://example.com/a" } }, { type: "fontFamily" }] },
      { type: "text", text: "rel", marks: [{ type: "link", attrs: { href: "/search?x=1" } }] },
      { type: "text", text: "proto", marks: [{ type: "link", attrs: { href: "//evil.test" } }] },
      { type: "text", text: "<img src=x onerror=alert(1)>" },
    ] },
    { type: "figure", attrs: { src: "https://evil.test/x.png", alt: "x" } },
    { type: "figure", attrs: { src: IMG, alt: "ok", caption: "Cap" } },
    { type: "figure", attrs: { src: `${R2}/banners/x.webp" onerror="x`, alt: "q" } },
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 999, rowspan: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "H" }] }] }] }] },
  ],
};
const clean = rt.sanitizeDoc(JSON.stringify(dirty));
const flat = JSON.stringify(clean);
check("sanitize: unknown node (script) dropped", !flat.includes("script") && !flat.includes("alert(1)\"}]}"));
check("sanitize: heading level clamped to H1–H4 range", clean.content[0].attrs.level === 2 && clean.content[0].attrs.textAlign === "center" && !("onclick" in clean.content[0].attrs));
check("sanitize: javascript: link removed, text kept", !flat.includes("javascript:") && flat.includes('"text":"bad"'));
check("sanitize: https and site-relative links kept", flat.includes("https://example.com/a") && flat.includes("/search?x=1"));
check("sanitize: protocol-relative link removed", !flat.includes("//evil.test"));
check("sanitize: unknown mark and style attr dropped", !flat.includes("fontFamily") && !flat.includes("color:red"));
check("sanitize: HTML in text stays plain text (rendered escaped)", flat.includes("<img src=x onerror=alert(1)>") && clean.content[1].content.at(-1).marks === undefined);
check("sanitize: third-party image dropped, own upload kept", !flat.includes("evil.test/x.png") && flat.includes(IMG) && flat.includes('"caption":"Cap"'));
check("sanitize: image URL with quote injection dropped", !flat.includes("onerror=\\\"x"));
check("sanitize: table colspan capped", clean.content.at(-1).content[0].content[0].attrs.colspan === 1);
check("sanitize: non-document / bad JSON => empty doc", JSON.stringify(rt.sanitizeDoc("{oops")) === JSON.stringify(rt.EMPTY_DOC) && rt.sanitizeDoc({ type: "paragraph" }).type === "doc");
let deep = { type: "text", text: "x" };
for (let i = 0; i < 60; i++) deep = { type: "blockquote", content: [deep] };
check("sanitize: nesting depth limited", JSON.stringify(rt.sanitizeDoc({ type: "doc", content: [deep] })).split("blockquote").length - 1 < 30);
check("docIsEmpty / docImages", rt.docIsEmpty(rt.EMPTY_DOC) && !rt.docIsEmpty(clean) && rt.docImages(clean).join() === IMG);

const md = `# Main title

## Why hire a smartphone photographer

Smartphones are **light**, *discreet* and __fast__. See [our search](https://phonephotography.in/search).

- Natural light
- Quick edits

1. Book
2. Shoot

> Tip: shoot at golden hour.

| Package | Price |
|---|---|
| Basic | ₹5,000 |

---
`;
const html = rt.markdownToHtml(md);
check("markdown: headings", html.includes("<h1>Main title</h1>") && html.includes("<h2>Why hire a smartphone photographer</h2>"));
check("markdown: bold / italic", html.includes("<strong>light</strong>") && html.includes("<em>discreet</em>") && html.includes("<strong>fast</strong>"));
check("markdown: link", html.includes('<a href="https://phonephotography.in/search">our search</a>'));
check("markdown: bullet + numbered lists", /<ul>\s*<li>Natural light<\/li>/.test(html) && /<ol>\s*<li>Book<\/li>/.test(html));
check("markdown: blockquote, table, separator", html.includes("<blockquote>") && html.includes("<table>") && html.includes("<th>Package</th>") && html.includes("<hr>"));
check("paste: ChatGPT copy-button Markdown (plain text only) is converted", rt.pasteAsMarkdown("", md));
check("paste: rich HTML with structure is used as HTML", !rt.pasteAsMarkdown("<h2>Title</h2><p><strong>x</strong></p>", md));
check("paste: plain prose is not treated as Markdown", !rt.pasteAsMarkdown("", "Just a sentence. Another one, with 3 numbers."));
check("paste: HTML wrapper without structure falls back to Markdown", rt.pasteAsMarkdown('<meta charset="utf-8"><span>## Title</span>', "## Title\n\n**bold**"));

// ---------- 2. Reserved slugs ----------
const resolveSrc = fs.readFileSync("src/lib/resolve.ts", "utf8");
const reserved = new Set([...resolveSrc.match(/RESERVED_SLUGS = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const top = [...fs.readdirSync("src/app"), ...fs.readdirSync("src/app/(site)")]
  .filter((n) => !n.startsWith("(") && !n.startsWith("[") && !n.startsWith("_") && !/\.(css|ico)$/.test(n) && !/^(layout|page|not-found|error|global-error|loading|globals)./.test(n))
  .map((n) => n.replace(/\.(tsx?|js)$/, "").replace(/\.(png|txt|xml)$/, ""));
const missing = [...new Set(top)].filter((n) => !reserved.has(n));
check("reserved slugs cover every top-level route", missing.length === 0, missing.join(", "));

// ---------- 3. Database ----------
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
class Rollback extends Error {}
try {
  await sql.begin(async (tx) => {
    const attempt = async (q) => {
      await tx`savepoint s`;
      try { const r = await q(); await tx`release savepoint s`; return { rows: r.count ?? r.length }; }
      catch (e) { await tx`rollback to savepoint s`; return { err: e.message }; }
    };
    const as = async (uid) => {
      await tx`reset role`;
      await tx`select set_config('request.jwt.claims', ${uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""}, true)`;
      await tx.unsafe(uid ? "set local role authenticated" : "set local role anon");
    };
    const user = async (email, role) => (await tx`insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), ${email}, ${tx.json({ role })}) returning id`)[0].id;
    const admin = await user("cms-admin@test.invalid", "admin");
    const cust = await user("cms-cust@test.invalid", "customer");
    const phot = await user("cms-phot@test.invalid", "photographer");
    const [svc] = await tx`insert into services (name, slug) values ('CMS Svc', 'cms-svc-zz') returning id`;
    const [st] = await tx`insert into states (name, slug) values ('CMS State', 'cms-state-zz') returning id`;
    const [st2] = await tx`insert into states (name, slug) values ('CMS State 2', 'cms-state2-zz') returning id`;
    const [ci] = await tx`insert into cities (state_id, name, slug) values (${st.id}, 'CMS City', 'cms-city-zz') returning id`;
    const [br] = await tx`insert into smartphone_brands (name, slug) values ('CMS Brand', 'cms-brand-zz') returning id`;
    const [br2] = await tx`insert into smartphone_brands (name, slug) values ('CMS Brand 2', 'cms-brand2-zz') returning id`;
    const [mo] = await tx`insert into smartphone_models (brand_id, name, slug) values (${br.id}, 'CMS Model', 'cms-model-zz') returning id`;

    // admin writes
    await as(admin);
    const ins = await attempt(() => tx`insert into blog_posts (title, slug) values ('Draft', 'cms-draft-zz')`);
    check("admin: create blog draft", !ins.err, ins.err);
    await attempt(() => tx`insert into blog_posts (title, slug, status) values ('Pub', 'cms-pub-zz', 'published')`);
    const [pub] = await tx`select published_at from blog_posts where slug = 'cms-pub-zz'`;
    check("publish sets published_at", !!pub?.published_at);
    await tx`update blog_posts set status = 'draft' where slug = 'cms-pub-zz'`;
    await tx`update blog_posts set status = 'published' where slug = 'cms-pub-zz'`;
    const [pub2] = await tx`select published_at from blog_posts where slug = 'cms-pub-zz'`;
    check("re-publish keeps first published_at", +pub2.published_at === +pub.published_at);
    const dup = await attempt(() => tx`insert into blog_posts (title, slug) values ('Dup', 'cms-draft-zz')`);
    check("duplicate blog slug rejected", /duplicate key|unique/i.test(dup.err ?? ""), dup.err);
    const badSlug = await attempt(() => tx`insert into blog_posts (title, slug) values ('Bad', 'Bad Slug!')`);
    check("invalid slug format rejected", /check constraint/i.test(badSlug.err ?? ""), badSlug.err);
    const lp = await attempt(() => tx`insert into landing_pages (name, slug, status, service_id, state_id, city_id, brand_id, model_id, min_price, max_price)
      values ('LP', 'cms-lp-zz', 'published', ${svc.id}, ${st.id}, ${ci.id}, ${br.id}, ${mo.id}, 1000, 9000)`);
    check("admin: create landing page with filters", !lp.err, lp.err);
    await attempt(() => tx`insert into landing_pages (name, slug) values ('LP draft', 'cms-lp-draft-zz')`);
    const wrongCity = await attempt(() => tx`insert into landing_pages (name, slug, state_id, city_id) values ('x', 'cms-x1-zz', ${st2.id}, ${ci.id})`);
    check("city outside the chosen state rejected", /city must belong/i.test(wrongCity.err ?? ""), wrongCity.err);
    const wrongModel = await attempt(() => tx`insert into landing_pages (name, slug, brand_id, model_id) values ('x', 'cms-x2-zz', ${br2.id}, ${mo.id})`);
    check("model outside the chosen brand rejected", /model must belong/i.test(wrongModel.err ?? ""), wrongModel.err);
    const cityNoState = await attempt(() => tx`insert into landing_pages (name, slug, city_id) values ('x', 'cms-x3-zz', ${ci.id})`);
    check("city without state rejected", !!cityNoState.err);
    const minMax = await attempt(() => tx`insert into landing_pages (name, slug, min_price, max_price) values ('x', 'cms-x4-zz', 5000, 1000)`);
    check("min price above max price rejected", /check constraint/i.test(minMax.err ?? ""), minMax.err);
    const negative = await attempt(() => tx`insert into landing_pages (name, slug, min_price) values ('x', 'cms-x5-zz', -1)`);
    check("negative price rejected", !!negative.err);
    const delSvc = await attempt(() => tx`delete from services where id = ${svc.id}`);
    check("deleting a service used by a landing page is refused", /foreign key/i.test(delSvc.err ?? ""), delSvc.err);
    const delModel = await attempt(() => tx`delete from smartphone_models where id = ${mo.id}`);
    check("deleting a model used by a landing page is refused", /foreign key/i.test(delModel.err ?? ""), delModel.err);

    // anon
    await as(null);
    check("anon: published post visible", (await tx`select 1 from blog_posts where slug = 'cms-pub-zz'`).length === 1);
    check("anon: draft post hidden", (await tx`select 1 from blog_posts where slug = 'cms-draft-zz'`).length === 0);
    check("anon: published landing page visible", (await tx`select 1 from landing_pages where slug = 'cms-lp-zz'`).length === 1);
    check("anon: draft landing page hidden", (await tx`select 1 from landing_pages where slug = 'cms-lp-draft-zz'`).length === 0);
    const anonIns = await attempt(() => tx`insert into blog_posts (title, slug) values ('x', 'cms-anon-zz')`);
    check("anon: cannot create posts", !!anonIns.err, anonIns.err);
    const anonUpd = await attempt(() => tx`update landing_pages set name = 'hacked' where slug = 'cms-lp-zz'`);
    check("anon: cannot edit landing pages", !!anonUpd.err || anonUpd.rows === 0, anonUpd.err);

    // non-admin signed-in users
    for (const [label, uid] of [["customer", cust], ["photographer", phot]]) {
      await as(uid);
      check(`${label}: draft post hidden`, (await tx`select 1 from blog_posts where slug = 'cms-draft-zz'`).length === 0);
      const i = await attempt(() => tx`insert into blog_posts (title, slug) values ('x', ${"cms-" + label + "-zz"})`);
      check(`${label}: cannot create posts`, /row-level security/i.test(i.err ?? ""), i.err);
      const u = await attempt(() => tx`update blog_posts set title = 'hacked' where slug = 'cms-pub-zz'`);
      check(`${label}: cannot edit published post`, !!u.err || u.rows === 0, u.err ?? `affected ${u.rows}`);
      const d = await attempt(() => tx`delete from landing_pages where slug = 'cms-lp-zz'`);
      check(`${label}: cannot delete landing page`, !!d.err || d.rows === 0, d.err ?? `affected ${d.rows}`);
      const p = await attempt(() => tx`update landing_pages set status = 'published' where slug = 'cms-lp-draft-zz'`);
      check(`${label}: cannot publish a draft`, !!p.err || p.rows === 0, p.err ?? `affected ${p.rows}`);
    }

    // admin sees drafts and can delete
    await as(admin);
    check("admin: sees drafts", (await tx`select 1 from blog_posts where slug = 'cms-draft-zz'`).length === 1);
    const del = await attempt(() => tx`delete from blog_posts where slug = 'cms-draft-zz'`);
    check("admin: delete post", !del.err && del.rows === 1, del.err);
    throw new Rollback();
  });
} catch (e) {
  if (!(e instanceof Rollback)) { console.error(e); failed++; }
} finally {
  await sql.end();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll CMS checks passed");
process.exit(failed ? 1 : 0);
