// Public-page caching checks.
//   Part A (no server): cache policy + invalidation plans (src/lib/edge-cache.ts, src/lib/cache-tags.ts).
//   Part B (running app, read-only): the response headers a CDN would see.
//     npm run build && npx next start -p 3100   then   APP_URL=http://localhost:3100 node scripts/test-cache.mjs
//   Part B is skipped when APP_URL is not set. Part C (edit -> public page updates) is scripts/test-cache-browser.mjs.
import { createHash } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";
import pathToRegexp from "next/dist/compiled/path-to-regexp/index.js";
const { match } = pathToRegexp;
import { BYPASS_QUERY, EDGE_SOURCES, EDGE_TTL, NON_HTML_REQUEST_HEADERS, PRIVATE_SOURCES, edgeHeaderRules } from "../src/lib/edge-cache.ts";
import { FOUND_MS, MISSING_MS, routeMemo } from "../src/lib/route-memo.ts";
import { BLOG_TAG, INDEX_TAG, PUBLIC_TAG, SITEMAP_TAG, blogPlan, landingPlan, Invalidation, photographerPlan } from "../src/lib/cache-tags.ts";

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : extra ? "  -> " + extra : ""}`); if (!ok) failed++; };

// ---------------- Part A: policy (the header rules next.config.ts sends) ----------------
const rules = edgeHeaderRules();
const ttlOf = (path) => {
  const hit = rules.find((r) => match(r.source)(path));
  return hit ? Number(/max-age=(\d+)/.exec(hit.headers[0].value)[1]) : null;
};
const TARGETS = [
  ["/", 1800], ["/phone-photographers/delhi", 3600], ["/phone-photographers/delhi/new-delhi", 1500], ["/phone-photographers/delhi/new-delhi/wedding", 1500],
  ["/phone-photographers/p/some-studio", 1200], ["/phone-photographers/p/some-studio/wedding", 1200], ["/services/wedding", 1800], ["/services", 1800], ["/blog/my-article", 86400],
  ["/locations", 900], ["/blog", 900], ["/contact-us", 900], ["/about-us", 900],
];
check("every edge header allows stale-while-revalidate and stale-if-error", rules.every((r) => /stale-while-revalidate=\d+/.test(r.headers[0].value) && /stale-if-error=\d+/.test(r.headers[0].value)));
for (const [path, ttl] of TARGETS) check(`policy ${path} -> ${ttl}s`, ttlOf(path) === ttl, String(ttlOf(path)));
for (const path of ["/phone-photographers", "/phone-photographers/p", "/search", "/login", "/admin/dashboard", "/admin/photographers", "/photographer/dashboard", "/photographer/login",
  "/reviewer/login", "/reviewer/account", "/api/auth/me", "/api/auth/login", "/api/health", "/some-landing-page", "/phone-photographers/p/a/b/c", "/phone-photographers/a/b/c/d"]) {
  check(`no edge TTL for ${path}`, ttlOf(path) === null, String(ttlOf(path)));
}
check("TTL table matches the agreed targets (30m/60m/25m/20m/30m/24h)", JSON.stringify(EDGE_TTL) === JSON.stringify({ home: 1800, state: 3600, city: 1500, profile: 1200, service: 1800, blog: 86400, index: 900 }));
check("every edge rule excludes RSC / prefetch / action / authorization requests", rules.every((r) => NON_HTML_REQUEST_HEADERS.every((h) => r.missing.some((m) => m.type === "header" && m.key === h))));
check("every edge rule excludes search / filter / pagination / _rsc query keys", rules.every((r) => BYPASS_QUERY.every((k) => r.missing.some((m) => m.type === "query" && m.key === k))));
check("RSC header and _rsc key are in the exclusion lists", NON_HTML_REQUEST_HEADERS.includes("rsc") && BYPASS_QUERY.includes("_rsc"));
check("edge rules only ever send Cloudflare-CDN-Cache-Control (browsers and Vercel ignore it)", rules.every((r) => r.headers.length === 1 && r.headers[0].key === "Cloudflare-CDN-Cache-Control"));
check("private sources cover admin, photographer, reviewer, login and auth routes", ["/admin/:path*", "/photographer/:path*", "/reviewer/:path*", "/login", "/api/auth/:path*"].every((p) => PRIVATE_SOURCES.includes(p)));
check("no private path matches an edge source", ["/admin/x", "/photographer/dashboard", "/reviewer/login", "/login", "/api/auth/me"].every((p) => Object.values(EDGE_SOURCES).flat().every((src) => !match(src)(p))));

// ---------------- Part A: the Proxy's route memo ----------------
{
  let clock = 0, loads = 0, exists = false;
  const memo = routeMemo(true, () => clock);
  const ask = () => memo("k", async () => (loads++, exists), Boolean);
  await ask(); exists = true;
  clock = MISSING_MS - 1;
  check("route memo: a 404 answer is reused below the negative lifetime", (await ask()) === false && loads === 1);
  clock = MISSING_MS;
  check("route memo: a newly published page is found after at most 10 s", MISSING_MS <= 10_000 && (await ask()) === true && loads === 2);
  clock += FOUND_MS - 1;
  check("route memo: an existing page is reused for 60 s", (await ask()) === true && loads === 2);
}

// ---------------- Part A: sitemap (app/sitemap.ts is tagged public, index, blog, sitemap) ----------------
{
  const sitemap = new Set([PUBLIC_TAG, INDEX_TAG, BLOG_TAG, SITEMAP_TAG]);
  const reaches = (tags) => tags.some((t) => sitemap.has(t));
  check("sitemap: photographer, article, landing page and site-wide writes all expire it",
    reaches(photographerPlan({ slug: "a", state: null, city: null, services: [] }).tags) && reaches(blogPlan(["x"]).tags) && reaches(landingPlan(["y"]).tags)
    && reaches(new Invalidation().all().effective.tags) && reaches(new Invalidation().effective.tags));
}

// ---------------- Part A: invalidation plans ----------------
const fp = { slug: "studio-a", state: "delhi", city: "new-delhi", services: ["wedding", "portrait"] };
const plan = photographerPlan(fp);
const has = (list, x) => list.includes(x);
check("profile change: own profile tag + paths", has(plan.tags, "photographer:studio-a") && has(plan.paths, "/phone-photographers/p/studio-a") && has(plan.paths, "/phone-photographers/p/studio-a/wedding"));
check("profile change: its state and city listings", has(plan.tags, "state:delhi") && has(plan.tags, "city:new-delhi") && has(plan.paths, "/phone-photographers/delhi") && has(plan.paths, "/phone-photographers/delhi/new-delhi") && has(plan.paths, "/phone-photographers/delhi/new-delhi/portrait"));
check("profile change: homepage, index and its service pages", has(plan.tags, "home") && has(plan.tags, "index") && has(plan.paths, "/") && has(plan.paths, "/services/wedding"));
check("profile change: NOT another photographer, another city or the whole site",
  !plan.tags.includes("photographer:studio-b") && !plan.tags.includes("city:mumbai") && !plan.tags.includes("state:gujarat") && !plan.tags.includes("public")
  && !plan.paths.some((p) => p.includes("studio-b") || p.includes("mumbai") || p.startsWith("/blog")));
const noLoc = photographerPlan({ slug: "x", state: null, city: null, services: [] });
check("photographer without a location: no state/city tags", !noLoc.tags.some((t) => t.startsWith("state:") || t.startsWith("city:")));

const blog = new Invalidation().blog(["old-slug", "new-slug"]).effective;
check("blog edit: article tags + URLs only", !blog.everything && has(blog.tags, "blog:old-slug") && has(blog.tags, "blog:new-slug") && has(blog.tags, "blog") && has(blog.paths, "/blog/new-slug") && !has(blog.tags, "home"));
const landing = new Invalidation().landing(["best-wedding"]).effective;
// The sitemap lists landing pages, so the edit also expires its cache entry.
check("landing page edit: its tag, the sitemap and its URL only", has(landing.tags, "landing:best-wedding") && has(landing.tags, "sitemap") && has(landing.paths, "/best-wedding") && landing.tags.length === 2);
const home = new Invalidation().home().effective;
check("homepage content edit: homepage only", !home.everything && home.tags.join() === "home" && home.paths.join() === "/");
const unknown = new Invalidation().effective;
check("write that records nothing flushes everything (safe default)", unknown.everything && has(unknown.tags, "public"));
const none = new Invalidation().none().effective;
check("write with no public effect (contact message) flushes nothing", !none.everything && none.tags.length === 0 && none.paths.length === 0);
const missing = new Invalidation().photographer(null).effective;
check("unknown photographer id flushes nothing", !missing.everything && missing.tags.length === 0);
check("site-wide change (branding / master data) flushes everything", new Invalidation().all().effective.everything);

// ---------------- Part B: live headers ----------------
const APP = process.env.APP_URL;
if (!APP) {
  console.log("SKIP  live header checks (set APP_URL, e.g. http://localhost:3100)");
} else {
  config({ path: ".env.local", quiet: true });
  const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
  const [post] = await sql`select slug from blog_posts where status = 'published' limit 1`.catch(() => []);
  const [ph] = await sql`select p.slug, s.slug as state, c.slug as city from photographers p join states s on s.id = p.state_id join cities c on c.id = p.city_id where p.status = 'approved' and c.is_active and s.is_active limit 1`;
  const [svc] = await sql`select s.slug from services s join packages k on k.service_id = s.id where k.status = 'published' and s.status = 'active' limit 1`;
  await sql.end();
  const get = (path, init = {}) => fetch(APP + path, { redirect: "manual", ...init });
  // An explicit "no-store" is the origin refusing the edge cache (writes, 404s): treated as "no edge TTL".
  const edge = (r) => { const v = r.headers.get("cloudflare-cdn-cache-control"); return v === "no-store" ? null : v; };
  const pages = [
    ["/", 1800], [`/phone-photographers/${ph.state}`, 3600], [`/phone-photographers/${ph.state}/${ph.city}`, 1500],
    [`/phone-photographers/p/${ph.slug}`, 1200], ...(svc ? [[`/services/${svc.slug}`, 1800]] : []), ...(post ? [[`/blog/${post.slug}`, 86400]] : []),
    ["/locations", 900], ["/about-us", 900], ["/contact-us", 900],
  ];
  for (const [path, ttl] of pages) {
    const r = await get(path);
    check(`live ${path}: 200 + Cloudflare-CDN-Cache-Control: public, max-age=${ttl}`, r.status === 200 && edge(r) === `public, max-age=${ttl}, stale-while-revalidate=3600, stale-if-error=86400`, `${r.status} ${edge(r)}`);
    check(`live ${path}: no Set-Cookie, no shared-cache leak via Cache-Control`, !r.headers.get("set-cookie") && !/\bpublic\b/.test(r.headers.get("cache-control") ?? ""), r.headers.get("cache-control") ?? "");
    check(`live ${path}: content-type is HTML`, (r.headers.get("content-type") ?? "").startsWith("text/html"));
  }
  if (!post) console.log("SKIP  blog article (no published post in this database)");

  // search / filters / pagination bypass
  for (const path of ["/search?q=wedding", "/phone-photographers?page=2", `/phone-photographers/${ph.state}?price=1`, "/?service=wedding", `/phone-photographers/p/${ph.slug}?service=${svc?.slug ?? "x"}`, "/blog?page=2", "/phone-photographers", "/search"]) {
    const r = await get(path);
    check(`live bypass ${path}`, edge(r) === null, String(edge(r)));
  }

  // RSC and HTML never share an entry: the RSC request gets no edge header and a different body
  const url = `/phone-photographers/${ph.state}`;
  const html = await get(url);
  const htmlBody = await html.text();
  for (const h of [{ RSC: "1" }, { RSC: "1", "Next-Router-Prefetch": "1" }, { RSC: "1", "Next-Router-State-Tree": "%5B%22%22%5D" }]) {
    // Next answers a bare RSC request with a redirect to ?_rsc=<hash>; follow it like the browser does. Neither step may carry an edge TTL.
    const first = await get(url, { headers: h });
    const next = first.status === 307 ? await get(first.headers.get("location"), { headers: h }) : first;
    const body = await next.text();
    const label = `live RSC ${Object.keys(h).join("+")}`;
    check(`${label}: redirect step has no edge header`, edge(first) === null, String(edge(first)));
    check(`${label}: RSC payload has no edge header, is not HTML, differs from the HTML`, edge(next) === null && !(next.headers.get("content-type") ?? "").startsWith("text/html") && body !== htmlBody, `${next.status} ${next.headers.get("content-type")} ${edge(next)}`);
  }
  check("live HTML response varies on RSC headers (origin sends Vary: rsc...)", /rsc/i.test(html.headers.get("vary") ?? ""), html.headers.get("vary") ?? "");
  check("live Authorization request is not marked cacheable", edge(await get(url, { headers: { Authorization: "Bearer x" } })) === null);

  // private data cannot leak: a visitor carrying session-looking cookies gets the identical page, no cookie set
  // Streamed HTML differs byte for byte between any two requests (suspense ids, chunk order): compare the visible text.
  const digest = (html) => createHash("sha256").update(html.replace(/<(script|style|template)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).digest("hex");
  const withCookie = await get(`/phone-photographers/p/${ph.slug}`, { headers: { Cookie: "sb-localhost-auth-token=eyJ.fake.session; other=1" } });
  const anon = await get(`/phone-photographers/p/${ph.slug}`);
  const [a, b] = [await withCookie.text(), await anon.text()];
  check("live public page is identical for anonymous and cookie-carrying visitors (no per-user content)", digest(a) === digest(b));
  check("live public page never sets a cookie", !withCookie.headers.get("set-cookie") && !anon.headers.get("set-cookie"));

  // private areas
  for (const path of ["/admin/dashboard", "/admin/photographers", "/photographer/dashboard", "/photographer/login", "/photographer/register", "/reviewer/login", "/reviewer/account", "/login"]) {
    const r = await get(path);
    const cc = r.headers.get("cache-control") ?? "";
    check(`live private ${path}: no edge header, never shared-cacheable`, edge(r) === null && /no-store|private/.test(cc) && !/\bpublic\b|s-maxage/.test(cc), `${r.status} ${cc}`);
  }
  const me = await get("/api/auth/me");
  check("live /api/auth/me: private, no-store", /no-store/.test(me.headers.get("cache-control") ?? "") && edge(me) === null);
  const login = await get("/api/auth/login", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  check("live POST /api/auth/login (cross-site): blocked, no-store, no edge header", login.status === 403 && /no-store/.test(login.headers.get("cache-control") ?? "") && edge(login) === null, `${login.status}`);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await get(`/phone-photographers/${ph.state}`, { method, headers: { "Content-Type": "application/json" }, body: "{}" });
    check(`live ${method} on a public page: no edge header`, edge(r) === null);
  }
}

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
