// Phase 8 SEO tests against the LOCAL database and a production build (`npm run build` first).
// Inserts committed fixtures (slugs start with "zzs<tag>"), starts `next start`, checks HTTP status, metadata, sitemap,
// robots and (optional) responsive layout in headless Chrome, then deletes every fixture row.
//   PW_DIR=<dir>/node_modules/playwright-core node scripts/test-seo.mjs        (add --purge to remove leftovers)
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";
import { createTestServer } from "./lib/test-server.mjs";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const PORT = process.env.TEST_PORT ?? "3109";
const APP = `http://localhost:${PORT}`;
const ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || "https://phonephotography.in").replace(/\/+$/, "");
const T = `zzs${Date.now().toString(36)}`;
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + extra}`); if (!ok) failed++; };
// A social-crawler UA makes Next put metadata in <head>; a plain UA gets the same tags streamed into <body>.
const get = async (path, ua = "facebookexternalhit/1.1") => { const r = await fetch(APP + path, { redirect: "manual", headers: { "user-agent": ua } }); return { status: r.status, html: await r.text(), headers: r.headers }; };
const attr = (html, re) => html.match(re)?.[1];
const meta = (html) => ({
  title: attr(html, /<title>([^<]*)<\/title>/),
  desc: attr(html, /<meta name="description" content="([^"]*)"/),
  robots: attr(html, /<meta name="robots" content="([^"]*)"/),
  canonical: attr(html, /<link rel="canonical" href="([^"]*)"/),
  ogImage: attr(html, /<meta property="og:image" content="([^"]*)"/),
  ogUrl: attr(html, /<meta property="og:url" content="([^"]*)"/),
  ogTitle: attr(html, /<meta property="og:title" content="([^"]*)"/),
  twCard: attr(html, /<meta name="twitter:card" content="([^"]*)"/),
});
const img = (n) => `https://img.test/${T}/${n}.webp`;
const ids = {};

async function seed() {
  const [s1] = await sql`insert into states (name, slug, is_active) values (${"ZZS State " + T}, ${T + "-state"}, true) returning id`;
  const [s2] = await sql`insert into states (name, slug, is_active) values (${"ZZS Bulk " + T}, ${T + "-bulk"}, true) returning id`;
  const [c1] = await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZS City " + T}, ${T + "-city"}, true) returning id`;
  await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZS Empty " + T}, ${T + "-empty"}, true)`;
  const [c3] = await sql`insert into cities (state_id, name, slug, is_active) values (${s1.id}, ${"ZZS Off " + T}, ${T + "-off"}, false) returning id`;
  const [c4] = await sql`insert into cities (state_id, name, slug, is_active) values (${s2.id}, ${"ZZS Bulk City " + T}, ${T + "-bulkcity"}, true) returning id`;
  const [v1] = await sql`insert into services (name, slug, description, status) values (${"ZZS Wedding " + T}, ${T + "-wedding"}, 'Wedding stories.', 'active') returning id`;
  const [v2] = await sql`insert into services (name, slug, status) values (${"ZZS Draft Only " + T}, ${T + "-draftonly"}, 'active') returning id`;
  const [v3] = await sql`insert into services (name, slug, status) values (${"ZZS Hidden " + T}, ${T + "-hidden"}, 'inactive') returning id`;
  let numbers = 0;
  const nextNumber = () => `+91 9${String(Date.now() % 1e6).padStart(6, "0")}${String(++numbers).padStart(3, "0")}`;
  const ph = async (key, status, cityId, stateId, o = {}) => {
    const bare = !!o.bare; // no about / images / social links: tests incomplete data
    const [p] = await sql`insert into photographers (user_id, business_name, slug, status, about, phone, whatsapp, banner_url, profile_photo_url, instagram_url, state_id, city_id)
      values (${randomUUID()}, ${o.name ?? `ZZS ${key} ${T}`}, ${`${T}-${key.toLowerCase()}`}, ${status}, ${bare ? null : `About ${key} ${T}`}, ${nextNumber()}, ${nextNumber()}, ${bare ? null : img(key + "-banner")}, ${bare ? null : img(key + "-dp")}, ${key === "A" ? "https://instagram.com/zzs" + T : null}, ${stateId}, ${cityId}) returning id, slug`;
    ids[key] = p.slug;
    return p;
  };
  const pkg = async (p, svc, level, status, name) => {
    const [k] = await sql`insert into packages (photographer_id, service_id, level, name, base_price, offer_price, status, short_description, inclusions)
      values (${p.id}, ${svc}, ${level}, ${name}, 6000, 4500, 'draft', ${`Short ${name}`}, 'One') returning id`;
    for (let i = 0; i < 3; i++) await sql`insert into package_images (package_id, image_url, alt_text, sort_order) values (${k.id}, ${img(i ? `${name}-${i}` : name)}, 'alt', ${i})`;
    if (status !== "draft") await sql`update packages set status = ${status} where id = ${k.id}`;
  };
  const A = await ph("A", "approved", c1.id, s1.id), B = await ph("B", "pending", c1.id, s1.id), E = await ph("E", "approved", c1.id, s1.id), D = await ph("D", "approved", c3.id, s1.id);
  for (const p of [A, B, E, D]) await sql`insert into photographer_services (photographer_id, service_id) values (${p.id}, ${v1.id})`;
  await pkg(A, v1.id, "basic", "published", `pkgA${T}`);
  await pkg(A, v2.id, "basic", "draft", `draftA${T}`); // draft: hidden
  await pkg(A, v3.id, "basic", "published", `hiddenA${T}`); // inactive service: hidden
  await pkg(B, v1.id, "basic", "published", `pkgB${T}`); // pending photographer: hidden
  await pkg(D, v1.id, "basic", "published", `pkgD${T}`); // approved, inactive city
  await pkg(E, v1.id, "premium", "pending_review", `pendE${T}`); // not published
  const F = await ph("F", "approved", c1.id, s1.id, { bare: true });
  const G = await ph("G", "approved", c1.id, s1.id, { name: `ZZS </script><b>G ${T}` });
  for (const p of [F, G]) await sql`insert into photographer_services (photographer_id, service_id) values (${p.id}, ${v1.id})`;
  await pkg(F, v1.id, "basic", "published", `pkgF${T}`);
  await pkg(G, v1.id, "basic", "published", `pkgG${T}`);
  const rv = (n, status) => sql`insert into service_reviews (reviewer_user_id, photographer_id, service_id, rating, title, reviewer_name, status) values (${randomUUID()}, ${A.id}, ${v1.id}, ${n}, ${"Review " + status}, 'Tester', ${status})`;
  await rv(4, "approved"); await rv(1, "pending"); await rv(1, "rejected"); // only the approved one may count
  // A location page is indexable only while something is on offer there: the bulk photographers each publish a package.
  // Service supply for the location + service rules (${T}-duo): two providers in one city, one in a second city.
  const [v4] = await sql`insert into services (name, slug, status) values (${"ZZS Duo " + T}, ${T + "-duo"}, 'active') returning id`;
  const [s3] = await sql`insert into states (name, slug, is_active) values (${"ZZS Two " + T}, ${T + "-two"}, true) returning id`;
  const [c5] = await sql`insert into cities (state_id, name, slug, is_active) values (${s3.id}, ${"ZZS North " + T}, ${T + "-north"}, true) returning id`;
  const [c6] = await sql`insert into cities (state_id, name, slug, is_active) values (${s3.id}, ${"ZZS South " + T}, ${T + "-south"}, true) returning id`;
  const [v5] = await sql`insert into services (name, slug, status) values (${"ZZS Spread " + T}, ${T + "-spread"}, 'active') returning id`;
  for (const [key, city, svc] of [["H", c5, v4], ["I", c5, v4], ["J", c5, v5], ["K", c6, v5]]) {
    const p = await ph(key, "approved", city.id, s3.id);
    await sql`insert into photographer_services (photographer_id, service_id) values (${p.id}, ${svc.id})`;
    await pkg(p, svc.id, "basic", "published", `pkg${key}${T}`);
  }
  for (let i = 0; i < 13; i++) {
    const p = await ph(`P${i}`, "approved", c4.id, s2.id);
    await sql`insert into photographer_services (photographer_id, service_id) values (${p.id}, ${v1.id})`;
    await pkg(p, v1.id, "basic", "published", `bulk${i}${T}`);
  }
}

const PREFIX = process.argv.includes("--purge") ? "zzs" : T;
async function cleanup() {
  await sql`delete from site_settings where key like 'page:/phone-photographers/zzs%'`;
  const rows = await sql`select id from photographers where slug like ${PREFIX + "%-%"}`;
  const [admin] = await sql`select id from auth.users where raw_app_meta_data->>'role' = 'admin' limit 1`;
  for (const p of rows) {
    await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: admin.id, role: "authenticated" })}, true)`;
      await tx`delete from photographers where id = ${p.id}`;
    });
  }
  await sql`delete from services where slug like ${PREFIX + "%"}`;
  await sql`delete from states where slug like ${PREFIX + "%"}`;
}

async function httpTests() {
  const st = `/phone-photographers/${T}-state`, ci = `${st}/${T}-city`, p = (k) => `/phone-photographers/p/${ids[k]}`, wed = `${T}-wedding`;
  const short = (s) => s.replaceAll(T, "…");

  // ---- HTTP status (real response codes, not page appearance)
  const status = {
    200: ["/", "/phone-photographers", "/services", "/og-default.png", "/search", "/locations", `/services/${wed}`, `/services/${T}-draftonly`, st, ci, `${st}/${wed}`, `${ci}/${wed}`, `${st}/${T}-empty`, `${st}/${T}-draftonly`, p("A"), `${p("A")}?service=${wed}`, p("E"), "/about-us", "/contact-us", "/privacy-policy", "/terms-and-conditions", "/earn", "/login", "/photographer/login", "/reviewer/login"],
    404: ["/services/zzs-nope", `/services/${T}-hidden`, "/phone-photographers/zzs-nope", `${st}/zzs-nope`, `${ci}/zzs-nope`, `${ci}/${T}-hidden`, `${st}/${T}-off`, `${st}/${T}-off/${wed}`, `${st}/zzs-nope/${wed}`, "/phone-photographers/zzs-nope/zzs-nope/zzs-nope", `${ci}/${wed}/extra`,
      "/phone-photographers/p/zzs-nope", p("B"), `${p("A")}/${wed}/extra`, "/phone-photographers/p"],
  };
  for (const [code, paths] of Object.entries(status)) {
    for (const path of paths) {
      const r = await get(path);
      check(`HTTP ${code} ${short(path)}`, r.status === Number(code), `got ${r.status}`);
      if (code === "404") check(`  404 keeps the not-found design + noindex: ${short(path)}`, r.html.includes("out of focus") && /name="robots" content="noindex/.test(r.html));
    }
  }

  // ---- metadata per route type
  const routes = {
    home: "/", photographers: "/phone-photographers", services: "/services", locations: "/locations", service: `/services/${wed}`, state: st, city: ci, cityService: `${ci}/${wed}`,
    profile: p("A"), about: "/about-us", contact: "/contact-us", privacy: "/privacy-policy", terms: "/terms-and-conditions", earn: "/earn",
  };
  const m = {};
  for (const [k, path] of Object.entries(routes)) {
    const x = (m[k] = meta((await get(path)).html));
    const canon = path === "/" ? ORIGIN : ORIGIN + path;
    check(`meta ${k}: title, description, canonical, index, OG, twitter`, !!x.title && !!x.desc && x.canonical === canon && x.robots === "index, follow" && x.ogUrl === canon && !!x.ogTitle && !!x.twCard, JSON.stringify(x));
  }
  const titles = Object.values(m).map((x) => x.title), descs = Object.values(m).map((x) => x.desc);
  check("all titles unique", new Set(titles).size === titles.length, titles.join(" | "));
  check("all descriptions unique", new Set(descs).size === descs.length);
  check("descriptions <= 160 chars", descs.every((d) => d.length <= 160));
  check("dynamic metadata uses DB content", m.profile.title.includes(`ZZS A ${T}`) && m.state.title.includes(`ZZS State ${T}`) && m.cityService.title.includes(`ZZS Wedding ${T}`) && m.service.desc.startsWith("16 smartphone photographers") /* A, F, G + 13 bulk */, JSON.stringify([m.profile.title, m.service.desc]));
  // Profiles share a generated card (app/og/p/[slug]) built from the photographer's images.
  check("OG image: profile uses its generated share card", m.profile.ogImage === `${ORIGIN}/og/p/${ids.A}` && m.profile.twCard === "summary_large_image", String(m.profile.ogImage));
  check("OG image: brand card for pages without a real image", m.about.ogImage === ORIGIN + "/og-default.png" && m.about.twCard === "summary_large_image", JSON.stringify(m.about));
  const og = await fetch(APP + "/og-default.png");
  check("OG brand card: 200 image/png", og.status === 200 && og.headers.get("content-type") === "image/png", `${og.status} ${og.headers.get("content-type")}`);
  check("html lang is en-IN", /<html lang="en-IN"/.test((await get("/about-us")).html));

  // ---- indexability decisions
  const nx = async (label, path, canonical, index) => {
    const x = meta((await get(path)).html);
    check(`${index ? "index" : "noindex"}: ${label}`, x.robots === (index ? "index, follow" : "noindex, follow") && x.canonical === ORIGIN + canonical, JSON.stringify(x));
  };
  await nx("empty city (no photographers)", `${st}/${T}-empty`, `${st}/${T}-empty`, false);
  await nx("state/service with no photographers", `${st}/${T}-draftonly`, `${st}/${T}-draftonly`, false);
  await nx("service with only draft packages", `/services/${T}-draftonly`, `/services/${T}-draftonly`, false);
  await nx("profile with no published package", p("E"), p("E"), false);
  await nx("service page filtered by query (canonical = clean URL)", `/services/${wed}?price=0-5000&city=x`, `/services/${wed}`, false);
  await nx("homepage filtered by query", "/?service=x", "/".replace(/^\/$/, ""), false);
  await nx("/search", "/search?q=x", "/search", false);
  // Location + service rules. ${wed} has A, F, G in one city; duo has two in one city; spread has one in each of two cities.
  const two = `/phone-photographers/${T}-two`, duo = `${T}-duo`, spread = `${T}-spread`;
  await nx("city+service with three providers", `${ci}/${wed}`, `${ci}/${wed}`, true);
  await nx("state+service with one city and two or more providers canonicalises to that city", `${st}/${wed}`, `${ci}/${wed}`, true);
  await nx("its canonical destination is indexable and self-canonical", `${two}/${T}-north/${duo}`, `${two}/${T}-north/${duo}`, true);
  await nx("same, second fixture", `${two}/${duo}`, `${two}/${T}-north/${duo}`, true);
  await nx("state+service covered by two cities", `${two}/${spread}`, `${two}/${spread}`, true);
  await nx("city+service with one provider", `${two}/${T}-north/${spread}`, `${two}/${T}-north/${spread}`, false);
  await nx("filtered one-city state+service keeps its own canonical (noindex never points elsewhere)", `${st}/${wed}?price=0-5000`, `${st}/${wed}`, false);
  const pkgSet = async (path) => [...new Set([...(await get(path)).html.matchAll(/href="\/phone-photographers\/p\/([^"]+)/g)].map((x) => x[1]))].sort().join();
  check("canonical destination lists exactly the same packages", (await pkgSet(`${two}/${duo}`)) === (await pkgSet(`${two}/${T}-north/${duo}`)));
  const bulk = `/phone-photographers/${T}-bulk`;
  await nx("bulk state page 1 (13 photographers)", bulk, bulk, true);
  await nx("bulk state page 2", `${bulk}?page=2`, `${bulk}?page=2`, true);
  await nx("bulk state page 3 (beyond last page)", `${bulk}?page=3`, `${bulk}?page=3`, false);
  for (const path of ["/photographer/login", "/photographer/register", "/photographer/verify", "/photographer/forgot-password", "/photographer/reset-password", "/reviewer/login", "/reviewer/register", "/reviewer/verify", "/reviewer/forgot-password", "/reviewer/reset-password", "/login"]) {
    const x = meta((await get(path)).html);
    check(`private noindex: ${path}`, /noindex/.test(x.robots ?? ""), JSON.stringify(x));
  }
  for (const path of ["/admin/dashboard", "/photographer/dashboard", "/photographer/profile", "/photographer/services"]) {
    const r = await get(path);
    check(`private not served to anonymous: ${path}`, r.status === 307 && /login/.test(r.headers.get("location") ?? ""), `status ${r.status}`);
  }

  // ---- internal links: only to canonical pages that have listings
  const stHtml = (await get(st, "Mozilla/5.0")).html;
  check("state page links its non-empty city and state+service page, not the empty city", stHtml.includes(`href="${ci}"`) && stHtml.includes(`href="${st}/${wed}"`) && !stHtml.includes(`href="${st}/${T}-empty"`) && !stHtml.includes(`href="${st}/${T}-draftonly"`));
  check("state page intro is factual (live count + lowest price)", /\d+ smartphone photographers? in ZZS State/.test(stHtml) && stHtml.includes("₹4,500"));
  check("no fixed price or delivery promise in location page text", !/₹1,999|delivered in|2 days/.test(stHtml));
  const svcHtml = (await get(`/services/${wed}`, "Mozilla/5.0")).html;
  // The service page shows the admin's location strip (state/city pages); city+service pages are linked from profiles and the sitemap.
  check("service page has no ?city= filter links", !/href="\/services\/[^"]*\?[^"]*city=/.test(svcHtml.replaceAll("&amp;", "&")));
  const ciSvcHtml = (await get(`${ci}/${wed}`, "Mozilla/5.0")).html;
  check("city+service page links back to the service page and the state", ciSvcHtml.includes(`href="/services/${wed}"`) && ciSvcHtml.includes(`href="${st}"`));
  check("homepage 'View all' never points unfiltered visitors at /search", !/href="\/search\?service=[^"&]*"/.test((await get("/", "Mozilla/5.0")).html));
  const hub = (await get("/services", "Mozilla/5.0")).html;
  // /services is prerendered and cached (refreshed by the admin's updateTag), so it shows the seeded services, not fixtures.
  const hubLinks = [...new Set([...hub.matchAll(/href="(\/services\/[^"?#]+)"/g)].map((x) => x[1]))];
  const hubBad = [];
  for (const l of hubLinks) if ((await get(l)).status !== 200) hubBad.push(l);
  check(`/services hub links ${hubLinks.length} service pages, all HTTP 200`, hubLinks.length > 0 && !hubBad.length, hubBad.join());

  // Header/footer menus, homepage strips and hubs link only indexable service/location pages (checked on whatever
  // data the build cached: e.g. an active service with no published package, or a curated city with no listings).
  const linked = new Set();
  for (const path of ["/", "/services", "/locations", "/about-us"]) {
    for (const x of (await get(path, "Mozilla/5.0")).html.matchAll(/href="(\/(?:services|photographers)\/[^"?#]+)"/g)) if (!x[1].startsWith("/phone-photographers/p/")) linked.add(x[1]);
  }
  const toNoindex = [];
  for (const l of linked) if (meta((await get(l)).html).robots !== "index, follow") toNoindex.push(l);
  check(`nav/hub links (${linked.size}) all point at indexable pages`, linked.size > 0 && !toNoindex.length, toNoindex.join(", "));

  // ---- robots.txt
  const robots = (await get("/robots.txt")).html;
  check("robots.txt: allows /, disallows admin/panel/auth/api, lists sitemap", /User-Agent: \*\s+Allow: \//.test(robots) && ["/admin", "/photographer/", "/reviewer/", "/login", "/api/"].every((d) => robots.includes(`Disallow: ${d}\n`)) && robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`), robots);
  check("robots.txt: /og/ share cards blocked for Googlebot only", /User-Agent: Googlebot[\s\S]*?Disallow: \/og\/\n/.test(robots) && !/User-Agent: \*[\s\S]*Disallow: \/og\//.test(robots), robots);
  check("robots.txt: does not block public pages or assets", !/Disallow: \/(photographers|services|locations|_next|seed|about-us|search)?\s*$/m.test(robots), robots);

  // ---- sitemap
  const sm = await get("/sitemap.xml");
  const locs = [...sm.html.matchAll(/<loc>([^<]*)<\/loc>/g)].map((x) => x[1]);
  const has = (path) => locs.includes(ORIGIN + path);
  check("sitemap: 200 XML", sm.status === 200 && /xml/.test(sm.headers.get("content-type") ?? ""));
  check("sitemap: no duplicate URLs", new Set(locs).size === locs.length);
  check("sitemap: canonical origin, no query/fragment/trailing slash", locs.every((l) => l.startsWith(ORIGIN) && !/[?#]/.test(l) && !l.endsWith("/")));
  check("sitemap: static pages", locs.includes(ORIGIN) && ["/phone-photographers", "/services", "/locations", "/earn", "/about-us", "/contact-us", "/privacy-policy", "/terms-and-conditions"].every(has));
  for (const [label, path] of [["service page", `/services/${wed}`], ["state", st], ["city", ci], ["city+service", `${ci}/${wed}`], ["approved profile", p("A")], ["bulk state", bulk], ["two-city state+service", `${two}/${spread}`], ["two-provider city+service", `${two}/${T}-north/${duo}`]]) check(`sitemap includes ${label}`, has(path));
  const excluded = [
    ["pending photographer profile", p("B")],
    ["approved profile with nothing published (noindex)", p("E")], ["empty city", `${st}/${T}-empty`], ["inactive city", `${st}/${T}-off`], ["state+service with no photographers", `${st}/${T}-draftonly`], ["state+service duplicating its only city", `${st}/${wed}`], ["second duplicate state+service", `${two}/${duo}`], ["one-provider city+service", `${two}/${T}-north/${spread}`], ["other one-provider city+service", `${two}/${T}-south/${spread}`],
    ["service with only draft packages", `/services/${T}-draftonly`], ["inactive service", `/services/${T}-hidden`],
    ["/search", "/search"], ["/login", "/login"], ["/admin/dashboard", "/admin/dashboard"], ["/photographer/login", "/photographer/login"], ["/reviewer/login", "/reviewer/login"],
  ];
  for (const [label, path] of excluded) check(`sitemap excludes ${label}`, !has(path));
  const lastmod = (path) => sm.html.split("<url>").find((u) => u.includes(`<loc>${ORIGIN + path}</loc>`))?.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1];
  check("sitemap: lastmod on profile and listing pages (from package/profile updates)", [p("A"), ci, `${ci}/${wed}`, `/services/${wed}`].every((x) => !Number.isNaN(Date.parse(lastmod(x) ?? ""))), [p("A"), ci].map(lastmod).join());
  check("sitemap: no auth/admin/panel URLs", !locs.some((l) => /\/(admin|login|reviewer)(\/|$)|\/photographer\//.test(l)));
  // Every sitemap URL answers 200, is indexable and self-canonical (sampled: all fixture URLs + all seeded URLs).
  const mine = locs.filter((l) => l.includes(T) || !l.includes("zzs"));
  let bad = [];
  for (const l of mine) {
    const r = await get(l.slice(ORIGIN.length) || "/");
    const x = meta(r.html);
    if (r.status !== 200 || x.robots !== "index, follow" || x.canonical !== l) bad.push(`${l} ${r.status} ${x.robots} ${x.canonical}`);
  }
  check(`sitemap: all ${mine.length} URLs return 200, index,follow and are self-canonical`, bad.length === 0, bad.slice(0, 5).join("\n"));
}

const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return { parseError: m[1].slice(0, 400) }; } });
const flat = (blocks) => blocks.flatMap((b) => b["@graph"] ?? [b]);

async function jsonLdTests() {
  const st = `/phone-photographers/${T}-state`, ci = `${st}/${T}-city`, p = (k) => `/phone-photographers/p/${ids[k]}`, wed = `${T}-wedding`;
  // `nodes`: every JSON-LD entity on the page (a block, or each item of a block's @graph).
  const page = async (path) => { const r = await get(path, "Mozilla/5.0"); const blocks = ldBlocks(r.html); return { ...r, blocks, nodes: flat(blocks) }; };
  const ofType = (r, t) => r.nodes.filter((x) => x["@type"] === t);

  // ---- homepage
  let r = await page("/");
  const n = flat(r.blocks);
  check("JSON-LD home: valid, WebSite + Organization with canonical url (+ FAQPage of the visible FAQs)", r.blocks.length <= 2 && r.blocks.every((x) => !x.parseError) && ["WebSite", "Organization"].every((t) => n.some((x) => x["@type"] === t && x.name === "PhonePhotography.in" && x.url === ORIGIN)), JSON.stringify(r.blocks));
  check("JSON-LD home: no invented logo, address, phone or rating", !/"(logo|address|telephone|aggregateRating|sameAs)"/.test(JSON.stringify(r.blocks)));

  // ---- landmarks, social image text, claims
  for (const path of ["/", "/about-us", "/services", ci, p("A")]) {
    const h = (await get(path, "Mozilla/5.0")).html;
    check(`semantics ${path}: one <main> landmark`, (h.match(/<main\b/g) ?? []).length === 1);
    check(`email ${path}: every visible mailto link sits inside email_off/email_on (Cloudflare obfuscation)`, !/mailto:/.test(h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--email_off-->.*?<!--email_on-->/gs, "")));
    check(`social ${path}: og:image has alt text`, /<meta property="og:image:alt" content="[^"]+"/.test(h));
  }
  const faq = JSON.stringify(ofType(r, "FAQPage"));
  check("claims: FAQ, llms.txt and Organization promise no portfolios", !/every profile shows|full portfolio|viewing the portfolio|compare (prices and )?portfolios/i.test(faq) && !/portfolio/i.test((await get("/llms.txt", "Mozilla/5.0")).html) && !/portfolio/i.test(JSON.stringify(ofType(r, "Organization"))));

  // ---- profile with full data
  r = await page(p("A"));
  let b = ofType(r, "LocalBusiness")[0];
  const url = ORIGIN + p("A");
  check("JSON-LD profile: one block, single LocalBusiness with DB values", r.blocks.length === 1 && ofType(r, "LocalBusiness").length === 1 && b["@id"] === url + "#business" && b.url === url && b.name === `ZZS A ${T}` && b.description === `About A ${T}` && b.areaServed?.name === `ZZS City ${T}`, JSON.stringify(b));
  check("JSON-LD profile: real https image, sameAs from visible social link", b.image === img("A-banner") && b.sameAs?.join() === `https://instagram.com/zzs${T}`, JSON.stringify(b));
  check("JSON-LD profile: address is only the visible city/state", JSON.stringify(b.address) === JSON.stringify({ "@type": "PostalAddress", addressLocality: `ZZS City ${T}`, addressRegion: `ZZS State ${T}`, addressCountry: "IN" }), JSON.stringify(b.address));
  check("JSON-LD profile: no phone or street address, and no pending or rejected review", !/telephone|streetAddress|postalCode|Review (pending|rejected)/i.test(JSON.stringify(b)));
  check("JSON-LD profile: approved review is nested in the business (author as the page shows it, no verified claim)", Array.isArray(b.review) && b.review.length === 1 && b.review[0]["@type"] === "Review" && b.review[0].author?.name === "Customer" && b.review[0].name === "Review approved" && b.review[0].reviewRating?.bestRating === 5 && !/verified/i.test(JSON.stringify(b.review)), JSON.stringify(b.review));
  // The rating sits on the business (Google shows stars there, not on a Service) and counts approved reviews only.
  check("JSON-LD profile: aggregateRating counts approved reviews only (4 / 1)", b.aggregateRating?.ratingValue === 4 && b.aggregateRating.reviewCount === 1 && b.aggregateRating.bestRating === 5, JSON.stringify(b.aggregateRating));
  const crumb = ofType(r, "BreadcrumbList")[0];
  check("JSON-LD profile: breadcrumb Photographers > state > city > name", crumb?.itemListElement.map((i) => i.item).join() === [ORIGIN + "/phone-photographers", ORIGIN + st, ORIGIN + ci, url].join() && crumb.itemListElement[3].name === `ZZS A ${T}`, JSON.stringify(crumb));
  check("profile links to its city+service and city listing pages", r.html.includes(`href="${ci}/${wed}"`) && r.html.includes(`href="${ci}"`));
  check("JSON-LD profile: values match the rendered page", r.html.includes(`ZZS A ${T}`) && r.html.includes(`About A ${T}`));

  // ---- profile with incomplete data
  r = await page(p("F"));
  b = ofType(r, "LocalBusiness")[0];
  check("JSON-LD profile (incomplete data): valid, optional keys omitted, no null/empty values", ofType(r, "LocalBusiness").length === 1 && b.name === `ZZS F ${T}` && !("image" in b) && !("description" in b) && !("sameAs" in b) && !/null|""|\[\]/.test(JSON.stringify(b)), JSON.stringify(b));

  // ---- escaping
  r = await page(p("G"));
  check("JSON-LD escapes </script> in data (valid JSON, no early tag close)", ofType(r, "LocalBusiness").length === 1 && ofType(r, "LocalBusiness")[0].name === `ZZS </script><b>G ${T}` && !r.html.includes("</script><b>G"), JSON.stringify(r.blocks).slice(0, 500) + " | raw idx " + r.html.indexOf("</script><b>G") + " ctx " + r.html.slice(Math.max(0, r.html.indexOf("</script><b>G") - 80), r.html.indexOf("</script><b>G") + 40));

  // ---- placeholder images are never emitted
  r = await page("/phone-photographers/p/demo-delhi-frames");
  check("JSON-LD seed profile: placeholder /seed/ images not shared as photos", ofType(r, "LocalBusiness").length === 1 && !("image" in ofType(r, "LocalBusiness")[0]) && !JSON.stringify(r.blocks).includes("/seed/"), JSON.stringify(r.blocks));

  // ---- service page with approved + pending + rejected reviews
  r = await page(`${p("A")}?service=${wed}`);
  b = ofType(r, "Service")[0];
  check("JSON-LD service: profile LocalBusiness + one Service, url selects the service, provider references the profile", ofType(r, "LocalBusiness").length === 1 && ofType(r, "Service").length === 1 && b.url === url + "?service=" + wed && b.provider?.["@id"] === url + "#business" && b.provider.name === `ZZS A ${T}` && b.serviceType === `ZZS Wedding ${T}` && b.name === `ZZS Wedding ${T} by ZZS A ${T}`, JSON.stringify(b));
  check("JSON-LD service: offers from the published package only (4500 INR)", b.offers?.length === 1 && b.offers[0].price === 4500 && b.offers[0].priceCurrency === "INR" && !JSON.stringify(b).includes("draftA") && !JSON.stringify(b).includes("hiddenA"), JSON.stringify(b.offers));
  check("JSON-LD service: carries no rating of its own", !("aggregateRating" in b), JSON.stringify(b.aggregateRating));
  const text = r.html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  check("JSON-LD service: rating and count match the visible page", text.includes("4.0 (1 review)") && text.includes("₹4,500"), text.slice(text.indexOf("Reviews"), text.indexOf("Reviews") + 120));
  check("JSON-LD service: no private data or review bodies", !/9876543210|Tester|Review (pending|rejected|approved)/.test(JSON.stringify(b)));
  check("JSON-LD service: real https image only", b.image === img(`pkgA${T}`), String(b.image));
  r = await page(`${p("F")}?service=${wed}`);
  b = ofType(r, "Service")[0];
  check("JSON-LD service without reviews/images: no aggregateRating, package image only, valid", ofType(r, "Service").length === 1 && b && !("aggregateRating" in b) && b.image === img(`pkgF${T}`), JSON.stringify(b));

  // ---- breadcrumbs mirror the visible trail
  const S = `ZZS State ${T}`, C = `ZZS City ${T}`, W = `ZZS Wedding ${T}`;
  const crumbCases = [
    ["state", st, [["Photographers", "/phone-photographers"], [S, st]]],
    ["city", ci, [["Photographers", "/phone-photographers"], [S, st], [C, ci]]],
    ["state+service", `${st}/${wed}`, [["Photographers", "/phone-photographers"], [S, st], [W, `${st}/${wed}`]]],
    ["city+service", `${ci}/${wed}`, [["Photographers", "/phone-photographers"], [S, st], [C, ci], [W, `${ci}/${wed}`]]],
  ];
  for (const [label, path, want] of crumbCases) {
    r = await page(path);
    // One @graph block = the breadcrumb + the page itself: a CollectionPage (part of the WebSite) for a state or city page,
    // a Service (priced from the listed packages) for a location + service page. A state or city page also carries two
    // separate blocks that are not part of that graph: a FAQPage (its visible FAQs) and an ItemList (the listed items).
    const SEPARATE = new Set(["FAQPage", "ItemList"]);
    const own = r.blocks.filter((b) => !SEPARATE.has(b["@type"]));
    const bc = ofType(r, "BreadcrumbList")[0];
    const isCombo = label.includes("service");
    const self = ofType(r, isCombo ? "Service" : "CollectionPage");
    const visible = (r.html.match(/<nav aria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ \/ /g, "/").trim();
    const ok = own.length === 1 && flat(own).length === 2 && r.blocks.length - own.length <= SEPARATE.size && !!bc && bc.itemListElement.length === want.length
      && want.every(([name, pth], i) => bc.itemListElement[i].position === i + 1 && bc.itemListElement[i].name === name && bc.itemListElement[i].item === ORIGIN + pth)
      && self.length === 1 && self[0].url === ORIGIN + path
      && (isCombo ? self[0].offers?.["@type"] === "AggregateOffer" && !!self[0].areaServed : self[0]["@id"] === ORIGIN + path + "#webpage" && self[0].isPartOf?.["@id"] === ORIGIN + "#website")
      && visible === want.map(([name]) => name).join("/");
    check(`JSON-LD breadcrumb ${label}: names/urls/positions match the visible breadcrumb`, ok, `${JSON.stringify(r.blocks)} visible="${visible}"`);
  }

  // ---- a service page: its breadcrumb plus one Service for India (priced from the published packages)
  r = await page(`/services/${wed}`);
  const svcCrumb = ofType(r, "BreadcrumbList"), svcNode = ofType(r, "Service");
  check("JSON-LD service page: BreadcrumbList Services > service plus one Service for India", r.blocks.length === 1 && r.nodes.length === 2 && svcCrumb.length === 1
    && svcCrumb[0].itemListElement?.map((i) => i.item).join() === `${ORIGIN}/services,${ORIGIN}/services/${wed}`
    && svcNode.length === 1 && svcNode[0].url === `${ORIGIN}/services/${wed}` && svcNode[0].areaServed?.name === "India" && svcNode[0].offers?.["@type"] === "AggregateOffer", JSON.stringify(r.blocks));
  // ---- site pages: exactly their page node (type per page) plus a Home > page breadcrumb
  for (const [path, type] of [["/about-us", "AboutPage"], ["/contact-us", "ContactPage"], ["/privacy-policy", "WebPage"], ["/terms-and-conditions", "WebPage"], ["/earn", "WebPage"], ["/locations", "CollectionPage"], ["/services", "CollectionPage"]]) {
    const sp = await page(path), node = ofType(sp, type)[0], crumb = ofType(sp, "BreadcrumbList")[0];
    check(`JSON-LD ${path}: ${type} + Home > page breadcrumb, nothing else`, sp.blocks.length === 1 && sp.nodes.length === 2 && node?.url === ORIGIN + path && node["@id"] === ORIGIN + path + "#webpage"
      && crumb?.itemListElement?.length === 2 && crumb.itemListElement[0].item === ORIGIN && crumb.itemListElement[1].item === ORIGIN + path, JSON.stringify(sp.blocks));
  }
  // ---- pages that must not carry structured data
  for (const path of ["/search", "/login", "/photographer/login", "/zzs-nope"]) {
    check(`no JSON-LD on ${path.replaceAll(T, "…")}`, (await page(path)).blocks.length === 0);
  }
  // ---- hidden content never appears in structured data
  for (const path of [p("A"), `${p("A")}?service=${wed}`, st, ci]) {
    const j = JSON.stringify((await page(path)).blocks);
    check(`no pending/rejected/draft names in JSON-LD: ${path.replaceAll(T, "…")}`, !/ZZS B |pkgB|pkgD|ZZS Off|draftA|hiddenA/.test(j));
  }
}

// Sitemap reacts to real edits: package/profile changes move <lastmod>; unpublished or pending content drops out.
async function sitemapFreshnessTests() {
  const ci = `/phone-photographers/${T}-state/${T}-city`, wed = `${T}-wedding`, p = (k) => `/phone-photographers/p/${ids[k]}`;
  // The sitemap is cached until a write made through the app expires it. These edits go straight to the database, so
  // the server is restarted before each read to see what a fresh build of the sitemap contains.
  const read = async (fresh = true) => {
    if (fresh) await restartServer();
    const xml = (await get("/sitemap.xml")).html;
    const urls = new Map(xml.split("<url>").slice(1).map((u) => [u.match(/<loc>([^<]*)<\/loc>/)?.[1].slice(ORIGIN.length) || "/", Date.parse(u.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1] ?? "")]));
    return urls;
  };
  const before = await read(false);
  await new Promise((r) => setTimeout(r, 1100)); // timestamps must be able to move forward
  await sql`update packages set short_description = ${"Edited " + T} where name = ${`pkgA${T}`}`;
  let after = await read();
  for (const path of [p("A"), ci, `${ci}/${wed}`, `/services/${wed}`]) check(`sitemap lastmod advances after a package edit: ${path.replaceAll(T, "…")}`, after.get(path) > before.get(path), `${before.get(path)} -> ${after.get(path)}`);
  check("sitemap lastmod of other profiles unchanged by that edit", after.get(p("F")) === before.get(p("F")));
  await new Promise((r) => setTimeout(r, 1100));
  await sql`update photographers set about = ${"Edited about " + T} where slug = ${ids.A}`;
  const afterProfile = await read();
  check("sitemap lastmod advances after a profile edit", afterProfile.get(p("A")) > after.get(p("A")), `${after.get(p("A"))} -> ${afterProfile.get(p("A"))}`);

  await sql`update packages set status = 'draft' where name = ${`pkgF${T}`}`; // F's only package unpublished
  await sql`update photographers set status = 'pending' where slug = ${ids.G}`; // G back to pending
  after = await read();
  check("sitemap drops a profile whose only package was unpublished", before.has(p("F")) && !after.has(p("F")));
  check("sitemap drops a profile that is no longer approved", before.has(p("G")) && !after.has(p("G")));
  check("sitemap keeps the city page that still has a provider", after.has(ci));
  check("sitemap drops city+service once only one provider is left", !after.has(`${ci}/${wed}`) && meta((await get(`${ci}/${wed}`)).html).robots === "noindex, follow");
  const gone = meta((await get(`${ci.replace(`/${T}-city`, "")}/${wed}`)).html);
  check("its state+service page turns noindex, not canonical to a noindex page", gone.robots === "noindex, follow" && gone.canonical === `${ORIGIN}/phone-photographers/${T}-state/${wed}`, JSON.stringify(gone));
  const xml = (await get("/sitemap.xml")).html;
  const one = `/phone-photographers/${T}-two/${T}-north/${T}-spread`, dupe = `/phone-photographers/${T}-state/${wed}`;
  const setCopy = async (path, value) => { await sql`insert into site_settings (key, value) values (${"page:" + path}, ${value}) on conflict (key) do update set value = excluded.value`; };
  await setCopy(one, '{"h1":"Own heading"}');
  await restartServer();
  check("an edited H1 alone does not make a one-provider page indexable", !(await get("/sitemap.xml")).html.includes(one + "<") && meta((await get(one)).html).robots === "noindex, follow");
  await setCopy(one, '{"text":"Written copy"}');
  await setCopy(dupe, '{"text":"Written copy"}');
  await restartServer();
  const withCopy = (await get("/sitemap.xml")).html;
  for (const path of [one, dupe]) {
    const x = meta((await get(path)).html);
    check(`admin copy makes it indexable, self-canonical and listed: ${path.replaceAll(T, "…")}`, withCopy.includes(path + "<") && x.robots === "index, follow" && x.canonical === ORIGIN + path, JSON.stringify(x));
  }
  check("sitemap: no empty city, inactive city or draft-only service", ![`/${T}-empty`, `/${T}-off`, `/services/${T}-draftonly`, `/${T}-state/${T}-draftonly`].some((x) => xml.includes(x + "<")));
}

async function browserTests() {
  if (!process.env.PW_DIR) return console.log("SKIP  browser tests (set PW_DIR to a playwright-core install)");
  const { chromium } = createRequire(import.meta.url)(process.env.PW_DIR);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const [label, w, h] of [["mobile 375", 375, 800], ["tablet 768", 768, 1024], ["desktop 1280", 1280, 900]]) {
      const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
      for (const path of ["/about-us", "/contact-us", "/privacy-policy", "/terms-and-conditions"]) {
        await page.goto(APP + path, { waitUntil: "load" });
        const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, h1: document.querySelectorAll("h1").length, hasHeader: !!document.querySelector("header"), hasFooter: !!document.querySelector("footer") }));
        check(`browser ${label}: ${path} no horizontal scroll, one h1, header + footer`, d.sw <= d.iw + 1 && d.h1 === 1 && d.hasHeader && d.hasFooter, JSON.stringify(d));
      }
      if (w === 375) {
        const resp = await page.goto(APP + "/phone-photographers/p/zzs-nope", { waitUntil: "load" });
        check("browser: invalid slug shows 404 page with HTTP 404", resp.status() === 404 && (await page.locator("body").innerText()).includes("out of focus"), `status ${resp.status()}`);
        await page.goto(APP + "/contact-us", { waitUntil: "load" });
        const txt = await page.locator("body").innerText();
        check("contact page: real contact form, no placeholder numbers", (await page.locator("form textarea").count()) >= 1 && !txt.includes("00000"));
      }
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- run
if (process.argv.includes("--purge")) { await cleanup(); await sql.end(); console.log("purged"); process.exit(0); }
// Its own isolated server (R2 stub, invalid R2 keys, build caches restored at the end): scripts/lib/test-server.mjs.
// restartServer() restarts THAT server, so it must be the only one on PORT (a busy port stops the run).
const srv = createTestServer({ port: PORT });
const { start: startServer, restart: restartServer } = srv;
try {
  await srv.begin(); // port free, build caches clean, snapshot taken (before any fixture exists)
  await seed();
  await startServer();
  await httpTests();
  await jsonLdTests();
  await sitemapFreshnessTests(); // mutates fixtures: keep after the read-only checks
  await browserTests();
} catch (e) {
  console.error("ERROR", e);
  failed++;
} finally {
  await srv.finish(); // stops the server, puts the build caches back as they were
  await cleanup().catch((e) => { console.error("CLEANUP FAILED", e); failed++; });
  await sql.end();
}
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
