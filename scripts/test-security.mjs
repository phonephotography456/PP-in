// Security regression tests (Phase 3). Sections run according to what is configured:
//   node scripts/test-security.mjs                      pure checks (CSRF, client IP, image signature, R2 key guard)
//   SECURITY_DB=1 DATABASE_URL=<DISPOSABLE db> ...      + RLS transaction setup and the shared rate limiter
//   APP_URL=http://localhost:3000 ...                   + CSRF and headers against a running app
//   R2_STUB_LOG=<file> (app started with r2-stub.cjs) + NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//                                                       + upload route cleanup (creates a trigger: disposable db only)
//   SERVER_LOG=<file with the app's stderr>              + Server Action cross-origin abort
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { spawnSync } from "node:child_process";

// Load the app's TypeScript modules directly: "@/x", extensionless imports and the server-only marker.
const SRC = new URL("../src/", import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    const base = spec.startsWith("@/") ? new URL(spec.slice(2), SRC).href : spec.startsWith(".") && ctx.parentURL?.startsWith(SRC.href) ? new URL(spec, ctx.parentURL).href : null;
    if (!base) return next(spec, ctx);
    try { return next(base + ".ts", ctx); } catch { return next(base + "/index.ts", ctx); }
  },
});
process.env.DATABASE_URL ??= "postgresql://x:x@127.0.0.1:1/x"; // pure checks import modules that require it
process.env.R2_PUBLIC_URL ??= "https://r2.test.invalid";

let failed = 0, passed = 0;
const check = (name, ok, extra = "") => { ok ? passed++ : failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + extra}`); };
const throws = async (fn, re) => { try { await fn(); return false; } catch (e) { return re.test(`${e.message} ${e.cause?.message ?? ""}`); } };

// ---------- pure ----------
const { sameOrigin } = await import("@/lib/csrf");
const h = (o) => new Headers({ host: "pp.test", ...o });
check("csrf: same origin accepted", sameOrigin(h({ origin: "https://pp.test", "sec-fetch-site": "same-origin" })));
check("csrf: same origin without Sec-Fetch-Site accepted", sameOrigin(h({ origin: "https://pp.test" })));
for (const [name, o] of [["missing Origin", {}], ["null Origin", { origin: "null" }], ["malformed Origin", { origin: "pp.test" }],
  ["cross origin", { origin: "https://evil.test" }], ["sibling subdomain", { origin: "https://a.pp.test" }], ["other port", { origin: "https://pp.test:444" }],
  ["Sec-Fetch-Site same-site", { origin: "https://pp.test", "sec-fetch-site": "same-site" }], ["Sec-Fetch-Site cross-site", { origin: "https://pp.test", "sec-fetch-site": "cross-site" }]]) {
  check(`csrf: ${name} rejected`, !sameOrigin(h(o)));
}

const { scrub, errorFields } = await import("@/lib/log");
const dirty = scrub("postgresql://u:pw@db:5432/x a@b.co +919876543210 Bearer abc.def eyJa.eyJb.sig");
check("log: URL password, email, phone and tokens redacted", !/pw@|a@b\.co|9876543210|abc\.def|eyJa/.test(dirty), dirty);
check("log: query parameters never logged", !errorFields(new Error("Failed query: select 1\nparams: Asha Rao,secret")).message.includes("Asha"));

const { scrubEvent } = await import("@/lib/sentry");
const sent = JSON.stringify(scrubEvent({
  message: "mail a@b.co ph 9876543210", user: { email: "u@x.co" },
  request: { method: "POST", url: "https://pp.test/search?q=hidden1", headers: { cookie: "hidden2" }, cookies: { s: "hidden3" }, data: "hidden4", query_string: "q=hidden5" },
  breadcrumbs: [{ data: { url: "/api/x?token=hidden6" } }],
}));
check("sentry: no user, headers, cookies, body, query strings, emails or numbers in events", !/hidden\d|a@b\.co|u@x\.co|9876543210/.test(sent) && sent.includes("https://pp.test/search"), sent);

const { checkEnv } = await import("@/lib/env");
const jwt = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;
const good = { DATABASE_URL: "postgresql://h/d", NEXT_PUBLIC_SUPABASE_URL: "https://s.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt("anon") };
check("env: complete configuration accepted", checkEnv(good).errors.length === 0, checkEnv(good).errors);
check("env: missing database refused", checkEnv({ ...good, DATABASE_URL: "" }).errors.length === 1);
check("env: service key as public key refused", checkEnv({ ...good, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt("service_role") }).errors.length === 1);
const leak = checkEnv({ ...good, NEXT_PUBLIC_SERVICE_ROLE_KEY: "topsecretvalue" }).errors;
check("env: public secret name refused without printing the value", leak.length === 1 && !leak[0].includes("topsecretvalue"), leak);

const { clientIp } = await import("@/lib/rate-limit");
const ip = (hops, headers) => { hops === undefined ? delete process.env.TRUSTED_PROXY_HOPS : (process.env.TRUSTED_PROXY_HOPS = hops); return clientIp(new Request("http://x", { headers })); };
check("ip: unset hops ignores forwarded headers", ip(undefined, { "x-forwarded-for": "1.1.1.1", "x-real-ip": "2.2.2.2" }) === "direct");
check("ip: 1 hop takes the proxy-appended entry, not the spoofed one", ip("1", { "x-forwarded-for": "6.6.6.6, 9.9.9.9" }) === "9.9.9.9");
check("ip: 2 hops", ip("2", { "x-forwarded-for": "6.6.6.6, 9.9.9.9, 10.0.0.1" }) === "9.9.9.9");
check("ip: X-Real-IP never trusted", ip("1", { "x-real-ip": "6.6.6.6" }) === "unknown");
for (const bad of ["", "abc", "-1", "NaN"]) check(`ip: hops=${JSON.stringify(bad)} trusts nothing`, ip(bad, { "x-forwarded-for": "6.6.6.6" }) === "direct");
for (const bad of ["1.5", "Infinity"]) check(`ip: hops=${bad} gives one bucket`, ip(bad, { "x-forwarded-for": "6.6.6.6, 7.7.7.7" }) === "unknown");
check("ip: short chain and junk give one bucket", ip("2", { "x-forwarded-for": "6.6.6.6" }) === "unknown" && ip("1", { "x-forwarded-for": "junk" }) === "unknown");

const { processImage } = await import("@/lib/image");
const sharp = (await import("sharp")).default;
const img = sharp({ create: { width: 8, height: 8, channels: 3, background: "#c33" } });
for (const f of ["jpeg", "png", "webp"]) check(`image: ${f} accepted`, (await processImage(await img.clone()[f]().toBuffer())).length > 0);
for (const [name, bytes] of [["svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')], ["gif", await img.clone().gif().toBuffer()], ["html", Buffer.from("<script>alert(1)</script>")]]) {
  check(`image: ${name} rejected`, await throws(() => processImage(bytes), /Only JPEG/));
}

const r2 = await import("@/lib/r2");
for (const key of ["banners/../x.webp", "packages/a/../b/c.webp", "anything.txt"]) {
  check(`r2: put and delete refuse ${key}`, (await throws(() => r2.putImage(key, Buffer.from("x")), /unexpected object key/)) && (await throws(() => r2.deleteKey(key), /unexpected object key/)));
}

// ---------- database (disposable) ----------
if (process.env.SECURITY_DB) {
  const { sql } = await import("drizzle-orm");
  const { db, client } = await import("@/db");
  const { withUser } = await import("@/db/with-user");
  const { withAnon } = await import("@/db/with-anon");
  const one = async (tx, q) => Array.from(await tx.execute(q))[0];
  const state = (tx) => one(tx, sql`select current_user::text as usr, current_setting('role') as role, current_setting('request.jwt.claims', true) as claims, auth.uid()::text as uid, current_setting('transaction_read_only') as ro`);
  const uid = "11111111-1111-4111-8111-111111111111";

  const now = await withUser(uid, state);
  const before = await db.transaction(async (tx) => { // the pre-Phase-2B two statements
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify({ sub: uid, role: "authenticated" })}, true)`);
    await tx.execute(sql`set local role authenticated`);
    return state(tx);
  });
  check("rls setup: withUser state identical to the old two-statement form", JSON.stringify(now) === JSON.stringify(before), JSON.stringify({ now, before }));
  check("rls setup: authenticated role and auth.uid()", now.usr === "authenticated" && now.uid === uid);
  const anon = await withAnon(state);
  check("rls setup: anon role, no identity, read only", anon.usr === "anon" && !anon.uid && anon.ro === "on", JSON.stringify(anon));
  check("rls setup: anon cannot write", await throws(() => withAnon((tx) => tx.execute(sql`create temp table t (x int)`)), /read-only|permission/));
  await throws(() => withUser(uid, () => { throw new Error("boom"); }), /boom/);
  const after = await Promise.all(Array.from({ length: 20 }, () => one(db, sql`select current_user::text as usr, current_setting('request.jwt.claims', true) as claims`)));
  check("rls setup: role and claims do not survive the transaction on any pooled connection", after.every((a) => a.usr !== "authenticated" && a.usr !== "anon" && !a.claims), JSON.stringify(after[0]));
  for (const evil of [`x', true), set_config('role', 'postgres', true) --`, `x","role":"service_role`]) {
    const s = await withUser(evil, (tx) => one(tx, sql`select current_user::text as usr, current_setting('request.jwt.claims') as claims`));
    const claims = JSON.parse(s.claims);
    check("rls setup: hostile user id stays data", s.usr === "authenticated" && claims.sub === evil && claims.role === "authenticated", JSON.stringify(s));
  }
  check("rls setup: non-uuid identity fails closed", await throws(() => withUser("not-a-uuid", (tx) => tx.execute(sql`select auth.uid()`)), /uuid/));

  // RLS through the real helpers: a pending profile is visible to its owner only.
  const mkUser = async () => (await one(db, sql`insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), ${`sec-${Math.random()}@test.invalid`}, '{"role":"photographer"}') returning id`)).id;
  const owner = await mkUser(), other = await mkUser(), slug = `sec-rls-${Date.now()}`;
  await db.execute(sql`insert into photographers (user_id, business_name, slug, status) values (${owner}, 'Sec', ${slug}, 'pending') on conflict (user_id) do update set slug = ${slug}`);
  const sees = async (tx) => Array.from(await tx.execute(sql`select slug from photographers where slug = ${slug}`)).length;
  check("rls setup: pending profile hidden from anon and another user, visible to owner", (await withAnon(sees)) === 0 && (await withUser(other, sees)) === 0 && (await withUser(owner, sees)) === 1);
  const ids = Array.from({ length: 30 }, (_, i) => (i % 2 ? owner : other));
  const got = await Promise.all(ids.map((id) => withUser(id, (tx) => one(tx, sql`select auth.uid()::text as uid`))));
  check("rls setup: concurrent transactions keep their own identity", got.every((r, i) => r.uid === ids[i]));

  const { userLimit } = await import("@/lib/rate-limit");
  const key = `sec-test:${Date.now()}`;
  await db.execute(sql`insert into app_private.rate_limits (key, count, reset_at) values (${key + ":old"}, 1, now() - interval '1 minute')`);
  const first = [await userLimit(key, 2, 60_000), await userLimit(key, 2, 60_000)];
  check("rate limit: expired rows swept without chance", !(await one(db, sql`select 1 from app_private.rate_limits where key = ${key + ":old"}`)));
  // A second process shares the budget.
  const child = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import postgres from "postgres"; const s = postgres(process.env.DATABASE_URL); const [r] = await s\`update app_private.rate_limits set count = count + 1 where key = \${process.argv[1]} returning count\`; console.log(r.count); await s.end();`, key], { encoding: "utf8" });
  const third = await userLimit(key, 3, 60_000);
  check("rate limit: bucket lives in Postgres, shared across processes", first.every((r) => r.ok) && child.stdout.trim() === "3" && !third.ok, `${child.stdout} ${child.stderr}`);
  await db.execute(sql`delete from app_private.rate_limits where key like 'sec-test:%'`);
  await client.end();
}

// ---------- running app ----------
const APP = process.env.APP_URL;
if (APP) {
  const post = (path, headers) => fetch(APP + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: "{}" });
  for (const path of ["login", "register", "verify", "resend", "forgot-password", "reset-password", "name", "logout"].map((p) => `/api/auth/${p}`).concat("/api/photographer/uploads", "/api/admin/uploads")) {
    const bad = await Promise.all([post(path, {}), post(path, { origin: "https://evil.example" }), post(path, { origin: APP, "sec-fetch-site": "cross-site" })]);
    const good = await post(path, { origin: APP });
    check(`http csrf: ${path} blocks cross-site, passes same-origin`, bad.every((r) => r.status === 403) && good.status !== 403, `${bad.map((r) => r.status)} / ${good.status}`);
  }
  // Other spellings of an auth route must not reach the handler without the check (400 is the handler's own answer).
  for (const [path, extra] of [["/api/auth/login/", {}], ["/api//auth/login", {}], ["/api/%61uth/login", {}], ["/API/auth/login", {}], ["/api/auth/login?x=1", {}],
    ["/api/auth/login", { "x-middleware-subrequest": "proxy:proxy:proxy:proxy:proxy" }], ["/api/auth/login", { "x-forwarded-host": "evil.example" }]]) {
    const r = await fetch(APP + path, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", origin: "https://evil.example", ...extra }, body: "{}" });
    check(`http csrf: no bypass via ${path} ${Object.keys(extra)}`, [403, 404, 308].includes(r.status), String(r.status));
  }
  for (const method of ["PUT", "PATCH", "DELETE"]) check(`http csrf: cross-site ${method} blocked`, (await fetch(`${APP}/api/auth/logout`, { method })).status === 403);

  // Server Actions use Next's own Origin check. Only meaningful against `next start` of the local build.
  const actions = Object.keys(JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")).node);
  const act = async (headers) => (await fetch(`${APP}/photographer/login`, { method: "POST", headers: { "next-action": actions[0], "content-type": "text/plain;charset=UTF-8", ...headers }, body: "[]" })).text();
  const logged = () => (process.env.SERVER_LOG ? readFileSync(process.env.SERVER_LOG, "utf8").split("Aborting the action").length - 1 : NaN);
  for (const origin of ["https://evil.example", "null"]) {
    const before = logged();
    await act({ origin });
    await new Promise((r) => setTimeout(r, 500));
    if (process.env.SERVER_LOG) check(`http csrf: server action with Origin ${origin} aborted`, logged() === before + 1);
  }

  check("http: GET /api/auth/me needs no Origin", (await fetch(APP + "/api/auth/me")).status === 200);
  const res = await fetch(APP + "/");
  check("http: enforced CSP", /frame-ancestors 'none'/.test(res.headers.get("content-security-policy") ?? "") && /object-src 'none'/.test(res.headers.get("content-security-policy") ?? ""));
  const ro = res.headers.get("content-security-policy-report-only") ?? "";
  check("http: report-only CSP without unsafe-eval", ro.includes("default-src 'self'") && !ro.includes("unsafe-eval"), ro);
}

// ---------- upload route cleanup (stubbed R2, disposable db) ----------
if (APP && process.env.R2_STUB_LOG) {
  const postgres = (await import("postgres")).default;
  const db = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  const API = process.env.NEXT_PUBLIC_SUPABASE_URL, SR = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = `sec${Date.now()}@example.test`, password = "Sec-Test-12345"; // gitleaks:allow (throwaway test user)
  const user = await (await fetch(`${API}/auth/v1/admin/users`, { method: "POST", headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" }, body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { role: "photographer" } }) })).json();
  const login = await fetch(`${APP}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", origin: APP }, body: JSON.stringify({ email, password, portal: "photographer" }) });
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const png = await img.clone().png().toBuffer();
  const upload = async (fields) => {
    writeFileSync(process.env.R2_STUB_LOG, "");
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.set("file", new Blob([png], { type: "image/png" }), "a.png");
    const res = await fetch(`${APP}/api/photographer/uploads`, { method: "POST", headers: { origin: APP, cookie }, body: form });
    return { status: res.status, log: readFileSync(process.env.R2_STUB_LOG, "utf8") };
  };
  let r = await upload({ kind: "logo" });
  check("upload: success stores and keeps the object", r.status === 201 && /PutObject/.test(r.log) && !/DeleteObject/.test(r.log), JSON.stringify(r));
  r = await upload({ kind: "package", targetId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" });
  check("upload: rejected target removes the object (uppercase id accepted by key guard)", r.status === 404 && /PutObject/.test(r.log) && /DeleteObject/.test(r.log), JSON.stringify(r));
  await db.unsafe(`create or replace function public.sec_test_fail() returns trigger language plpgsql as $$ begin raise exception 'sec test commit failure'; end $$;
    create constraint trigger sec_test_commit after update on public.photographers deferrable initially deferred for each row execute function public.sec_test_fail();`);
  try {
    r = await upload({ kind: "logo" });
    check("upload: failure at COMMIT keeps the new object", r.status >= 400 && /PutObject/.test(r.log) && !/DeleteObject/.test(r.log), JSON.stringify(r));
  } finally {
    await db.unsafe("drop trigger sec_test_commit on public.photographers; drop function public.sec_test_fail();");
    await db.end();
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
