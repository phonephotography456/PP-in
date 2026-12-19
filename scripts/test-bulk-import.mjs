// Bulk import checks against the LOCAL database (real RLS, triggers and admin_create_photographer).
// Writes test rows (emails @bulk-import-test.invalid, plus one temporary trigger) and removes them again at the end.
// Refuses to run against anything but a local database.
// lib/bulk-import.ts imports "server-only", which only Next resolves: point NODE_PATH at a folder holding an empty
// server-only/index.js stub.
//   NODE_PATH=<stub folder> npx tsx --env-file=.env.local scripts/test-bulk-import.mjs
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import postgres from "postgres";
import { PACKAGE_HEADERS, PHOTOGRAPHER_HEADERS, PublishBlocked, SAMPLE_EMAILS, buildTemplate, importWorkbook, publishDraftTx } from "../src/lib/bulk-import.ts";
import { withUser } from "../src/db/with-user.ts";
import { approvePhotographer } from "../src/lib/admin.ts";
// By name: the app code and this script may load lib/admin.ts as two module instances, so instanceof is not reliable here.
const isBlocked = (e) => e?.constructor?.name === "ApprovalBlocked" && e.code === "P0001";

if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(process.env.DATABASE_URL).hostname)) throw new Error("Refusing to run: DATABASE_URL is not local.");
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
const DOMAIN = "@bulk-import-test.invalid";
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? " – " + extra : ""}`); if (!ok) failed++; };
const phone = () => `9${String(randomInt(0, 1e9)).padStart(9, "0")}`;

// Child mode (used by the interruption test): run one import and exit; the parent may kill this process mid-way.
if (process.argv[2] === "--child") {
  const { readFileSync } = await import("node:fs");
  const [a] = await sql`select id from auth.users where raw_app_meta_data->>'role' = 'admin' limit 1`;
  await importWorkbook(a.id, readFileSync(process.argv[3]));
  process.exit(0);
}

const cleanup = async () => {
  await sql`drop trigger if exists bulk_test_fail on public.packages`;
  await sql`drop function if exists public.bulk_test_fail()`;
  // Deleting a photographer needs an admin actor (cascade trigger), so use the same SQL function the Admin panel uses.
  const [admin] = await sql`select id from auth.users where raw_app_meta_data->>'role' = 'admin' limit 1`;
  const ids = await sql`select id from public.photographers where email like ${"%" + DOMAIN} or email = any(${[...SAMPLE_EMAILS]})`;
  for (const { id } of ids) {
    await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: admin.id, role: "authenticated" })}, true), set_config('role', 'authenticated', true)`;
      await tx`select public.admin_delete_photographer(${id})`;
    });
  }
  await sql`delete from auth.users where email like ${"%" + DOMAIN} or email = any(${[...SAMPLE_EMAILS]})`;
};

// Test data filled in by default so each test only states what it is about: `services` rows ({ Email, Service }) go into the
// photographer's comma-separated Services cell (default: the first service); WhatsApp, About, Smartphones and Instagram URL
// get valid values; a photographer without any package row gets one. A test overrides a field, e.g. { Services: "" }.
const DEF = { s1: "", ph1: "" };
async function workbook({ photographers, services = [], packages = [], autoPackages = true, omitHeader }) {
  const wb = new ExcelJS.Workbook();
  const byEmail = new Map();
  for (const s of services) byEmail.set(s.Email, [...(byEmail.get(s.Email) ?? []), s.Service]);
  const full = photographers.map((r) => ({
    WhatsApp: r.Phone, About: "About text", Smartphones: DEF.ph1, "Instagram URL": "https://www.instagram.com/test",
    Services: (byEmail.get(r.Email) ?? [DEF.s1]).join(", "), ...r,
  }));
  const withPackages = [...packages];
  if (autoPackages) {
    for (const r of full) {
      if (withPackages.some((k) => k.Email === r.Email)) continue;
      withPackages.push({ Email: r.Email, Service: r.Services.split(",")[0].trim(), Level: "basic", "Base Price": "5000", "Offer Price": "3999", Inclusions: "2 hours; 20 photos", Reels: "0", "Edited Photos": "20", "Delivery Days": "5" });
    }
  }
  for (const [name, headers, rows] of [["Photographers", PHOTOGRAPHER_HEADERS, full], ["Packages", PACKAGE_HEADERS, withPackages]]) {
    const ws = wb.addWorksheet(name);
    const hs = headers.filter((h) => h !== omitHeader);
    ws.addRow([...hs]);
    for (const r of rows) ws.addRow(hs.map((h) => r[h] ?? ""));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const counts = async (mail) => ({
  users: (await sql`select count(*)::int n from auth.users where email = ${mail}`)[0].n,
  profiles: (await sql`select count(*)::int n from public.photographers where email = ${mail}`)[0].n,
  services: (await sql`select count(*)::int n from public.photographer_services ps join public.photographers p on p.id = ps.photographer_id where p.email = ${mail}`)[0].n,
  packages: (await sql`select count(*)::int n from public.packages k join public.photographers p on p.id = k.photographer_id where p.email = ${mail}`)[0].n,
});

try {
  await cleanup();
  const [admin] = await sql`select id from auth.users where raw_app_meta_data->>'role' = 'admin' limit 1`;
  const [loc] = await sql`select s.name as state, c.name as city from public.cities c join public.states s on s.id = c.state_id limit 1`;
  const svc = await sql`select name from public.services where status = 'active' order by name limit 2`;
  if (!admin || !loc || svc.length < 2) throw new Error("Local database needs an admin, a city and two active services.");
  const [s1, s2] = svc.map((s) => s.name);
  const mods = await sql`select b.name || ' ' || m.name as full from public.smartphone_models m join public.smartphone_brands b on b.id = m.brand_id where m.status = 'active' and b.status = 'active' order by b.name, m.name limit 2`;
  if (mods.length < 2) throw new Error("Local database needs two active smartphone models.");
  const [ph1, ph2] = mods.map((m) => m.full);
  DEF.s1 = s1; DEF.ph1 = ph1;
  const base = { State: loc.state, City: loc.city };
  const pkg = (email, service, level, extra = {}) => ({ Email: email, Service: service, Level: level, "Base Price": "5000", "Offer Price": "3999", Inclusions: "2 hours; 20 edited photos", Reels: "0", "Edited Photos": "20", "Delivery Days": "5", ...extra });

  // --- template ---
  const tpl = new ExcelJS.Workbook();
  await tpl.xlsx.load(await buildTemplate(admin.id));
  check("workbook has Instructions, Photographers, Packages, Lists and no Services sheet", !tpl.getWorksheet("Services") && ["Instructions", "Photographers", "Packages", "Lists"].every((n) => tpl.getWorksheet(n)));
  const sampleFile = await buildTemplate(admin.id);
  const sampleBook = new ExcelJS.Workbook();
  await sampleBook.xlsx.load(sampleFile);
  check("sample has example rows on both data sheets", ["Photographers", "Packages"].every((n) => sampleBook.getWorksheet(n).rowCount > 1));
  const sample = await importWorkbook(admin.id, sampleFile);
  check("downloaded sample uploads as-is with no errors (2 drafts)", sample.imported === 2 && sample.errors.length === 0 && sample.failed === 0, JSON.stringify(sample));
  const [sd] = await sql`select count(*)::int n, bool_and(is_draft) d, (select count(*)::int from public.packages k join public.photographers p2 on p2.id = k.photographer_id where p2.email = any(${[...SAMPLE_EMAILS]})) pk from public.photographers where email = any(${[...SAMPLE_EMAILS]})`;
  check("sample photographers are drafts with their packages", sd.n === 2 && sd.d && sd.pk >= 3, JSON.stringify(sd));
  check("uploading the sample again skips both", (await importWorkbook(admin.id, sampleFile)).skipped === 2);

  // --- valid import ---
  const [a, b, c] = ["a", "b", "c"].map((x) => `${x}${DOMAIN}`);
  const good = await workbook({
    photographers: [
      { ...base, Email: a, "Business Name": "BulkTest A", Phone: phone(), Smartphones: `${ph1}, ${ph2}`, About: "About A", "Instagram URL": "https://instagram.com/a" },
      { ...base, Email: b, "Business Name": "BulkTest B", Phone: phone() },
      { ...base, Email: c.toUpperCase(), "Business Name": "BulkTest C", Phone: phone(), WhatsApp: phone() },
    ],
    services: [{ Email: a, Service: s1 }, { Email: a, Service: s2 }, { Email: b, Service: s1 }],
    packages: [pkg(a, s1, "basic"), pkg(a, s1, "premium", { "Travel/Stay": "yes" }), pkg(a, s2, "standard", { "YouTube URL": "https://youtu.be/dQw4w9WgXcQ" }), pkg(b, s1, "basic")],
  });
  const r1 = await importWorkbook(admin.id, good);
  check("3 photographers imported, no errors", r1.imported === 3 && r1.errors.length === 0 && r1.failed === 0, JSON.stringify(r1));
  const rows = await sql`select email, status, state_id is not null as st, city_id is not null as ct from public.photographers where email like ${"%" + DOMAIN} order by email`;
  check("all imported photographers are pending with state and city", rows.length === 3 && rows.every((r) => r.status === "pending" && r.st && r.ct));
  const [pk] = await sql`select count(*)::int n, count(*) filter (where k.status = 'draft')::int d, min(name) filter (where level = 'basic') nm, bool_and(price = offer_price) pr from public.packages k join public.photographers p on p.id = k.photographer_id where p.email = ${a}`;
  check("A has 3 draft packages named by level, price = offer price", pk.n === 3 && pk.d === 3 && pk.nm === "Basic" && pk.pr);
  check("A has 2 services", (await counts(a)).services === 2);
  check("A has 2 smartphones from the Smartphones cell", (await sql`select count(*)::int n from public.photographer_phones pp join public.photographers p on p.id = pp.photographer_id where p.email = ${a}`)[0].n === 2);
  check("login created with photographer role and confirmed email", (await sql`select count(*)::int n from auth.users where email = ${a} and raw_app_meta_data->>'role' = 'photographer' and email_confirmed_at is not null`)[0].n === 1);
  const visible = await sql.begin(async (tx) => {
    await tx`set local role anon`;
    return (await tx`select count(*)::int n from public.photographers where business_name like 'BulkTest%'`)[0].n;
  });
  check("anonymous visitors see none of them", visible === 0, `visible=${visible}`);

  // --- re-upload skips existing, changes nothing ---
  const r2 = await importWorkbook(admin.id, good);
  check("re-upload: 0 imported, 3 skipped", r2.imported === 0 && r2.skipped === 3 && r2.errors.length === 0, JSON.stringify(r2));
  const changed = await importWorkbook(admin.id, await workbook({ photographers: [{ ...base, Email: a, "Business Name": "BulkTest CHANGED", Phone: phone() }] }));
  const [nm] = await sql`select business_name from public.photographers where email = ${a}`;
  check("existing photographer is never overwritten", changed.skipped === 1 && nm.business_name === "BulkTest A");

  // An approved photographer is public, but their draft packages still are not.
  await sql`update public.photographers set status = 'approved' where email = ${a}`;
  const pub = await sql.begin(async (tx) => {
    await tx`set local role anon`;
    return {
      people: (await tx`select count(*)::int n from public.photographers where business_name = 'BulkTest A'`)[0].n,
      packages: (await tx`select count(*)::int n from public.packages k join public.photographers p on p.id = k.photographer_id where p.business_name = 'BulkTest A'`)[0].n,
    };
  });
  check("approved photographer is visible, but its draft packages are not", pub.people === 1 && pub.packages === 0, JSON.stringify(pub));
  await sql`update public.photographers set status = 'pending' where email = ${a}`;

  // --- the Smartphones cell: unknown and repeated entries are reported per cell ---
  const [phBad, phDup] = [`phbad${DOMAIN}`, `phdup${DOMAIN}`];
  const phr = await importWorkbook(admin.id, await workbook({ autoPackages: true, photographers: [
    { ...base, Email: phBad, "Business Name": "BulkTest PhBad", Phone: phone(), Smartphones: `${ph1}, Nokia 3310 Imaginary` },
    { ...base, Email: phDup, "Business Name": "BulkTest PhDup", Phone: phone(), Smartphones: `${ph1}, ${ph1.toLowerCase()}` },
  ] }));
  check("unknown smartphone reported (Photographers, row 2, Smartphones)", phr.errors.some((e) => e.row === 2 && e.column === "Smartphones" && /not found/.test(e.message)));
  check("same smartphone twice reported (row 3, Smartphones); neither imported", phr.errors.some((e) => e.row === 3 && e.column === "Smartphones") && phr.imported === 0);

  // --- the Services cell: one comma = one service; spaces and a trailing comma are tolerated; repeats are an error ---
  const cellOk = `cell1${DOMAIN}`, cellDup = `cell2${DOMAIN}`;
  const cell = await importWorkbook(admin.id, await workbook({ photographers: [
    { ...base, Email: cellOk, "Business Name": "BulkTest Cell", Phone: phone(), Services: `  ${s1} ,${s2},  ` },
    { ...base, Email: cellDup, "Business Name": "BulkTest Dup", Phone: phone(), Services: `${s1}, ${s1}` },
  ] }), { skipInvalid: true });
  check("services in one cell: 2 comma-separated services saved", cell.imported === 1 && (await counts(cellOk)).services === 2, JSON.stringify(cell));
  check("same service twice in the cell is reported (Photographers, row 3, Services)", cell.errors.some((e) => e.sheet === "Photographers" && e.row === 3 && e.column === "Services") && (await counts(cellDup)).profiles === 0);

  // --- mandatory content: every photographer needs all required fields, a valid service, a smartphone and a package ---
  const m = (k) => `m${k}${DOMAIN}`;
  const good1 = { ...base, Email: m("ok"), "Business Name": "BulkTest M OK", Phone: phone() };
  const cases = [
    ["no services (empty cell)", { Services: "" }, "Services"],
    ["only an unknown service", { Services: "No Such Service" }, "Services"],
    ["no smartphone", { Smartphones: "" }, "Smartphones"],
    ["no WhatsApp", { WhatsApp: "" }, "WhatsApp"],
    ["no about text", { About: "" }, "About"],
    ["no Instagram link", { "Instagram URL": "" }, "Instagram URL"],
    ["Instagram link on another site", { "Instagram URL": "https://example.com/x" }, "Instagram URL"],
    ["no business name", { "Business Name": "" }, "Business Name"],
    ["no city", { City: "" }, "City"],
  ];
  const mandatory = [good1, ...cases.map(([, extra], i) => ({ ...base, Email: m(i), "Business Name": `BulkTest M${i}`, Phone: phone(), ...extra }))];
  const held = await importWorkbook(admin.id, await workbook({ photographers: mandatory }));
  check("errors hold the whole import: nothing written, the admin is asked", held.held && held.imported === 0 && held.awaiting === 1 && held.failed === cases.length, JSON.stringify({ held: held.held, imported: held.imported, awaiting: held.awaiting, failed: held.failed }));
  check("nothing was written while held", (await counts(m("ok"))).profiles === 0);
  cases.forEach(([name, , column], i) => check(`photographer with ${name}: error on Photographers row ${i + 3}, column ${column}`, held.errors.some((e) => e.sheet === "Photographers" && e.row === i + 3 && e.column === column), JSON.stringify(held.errors.filter((e) => e.row === i + 3))));
  const skipped = await importWorkbook(admin.id, await workbook({ photographers: mandatory }), { skipInvalid: true });
  check("skip option: only the complete photographer is imported", skipped.imported === 1 && !skipped.held && (await counts(m("ok"))).profiles === 1 && (await counts(m(0))).profiles === 0 && (await counts(m(1))).profiles === 0, JSON.stringify({ imported: skipped.imported, held: skipped.held }));
  const noPkg = await importWorkbook(admin.id, await workbook({ autoPackages: false, photographers: [{ ...base, Email: m("nopkg"), "Business Name": "BulkTest NoPkg", Phone: phone() }] }), { skipInvalid: true });
  check("photographer without any package is not imported", noPkg.imported === 0 && noPkg.errors.some((e) => /No valid package/.test(e.message)) && (await counts(m("nopkg"))).profiles === 0);
  const noCol = await importWorkbook(admin.id, await workbook({ omitHeader: "Smartphones", photographers: [{ ...base, Email: m("nocol"), "Business Name": "BulkTest NoCol", Phone: phone() }] }), { skipInvalid: true });
  check("a missing mandatory column is a file error and imports nothing", noCol.imported === 0 && noCol.errors.some((e) => e.column === "Smartphones" && /missing/.test(e.message)) && (await counts(m("nocol"))).profiles === 0);

  // --- check-only preview: every photographer is listed as valid, already exists or error; nothing is written ---
  const pv = { ok: `pvok${DOMAIN}`, dupFile: `pvdup${DOMAIN}`, bad: `pvbad${DOMAIN}` };
  const pvPhone = phone();
  const pvFile = await workbook({ photographers: [
    { ...base, Email: pv.ok, "Business Name": "BulkTest PvOK", Phone: phone() },
    { ...base, Email: a, "Business Name": "BulkTest A again", Phone: phone() },
    { ...base, Email: pv.bad, "Business Name": "BulkTest PvBad", Phone: phone(), Services: "" },
    { ...base, Email: `pvnum${DOMAIN}`, "Business Name": "BulkTest PvNum", Phone: (await sql`select phone from public.photographers where email = ${a}`)[0].phone },
    { ...base, Email: pv.dupFile, "Business Name": "BulkTest PvDup1", Phone: pvPhone },
    { ...base, Email: pv.dupFile, "Business Name": "BulkTest PvDup2", Phone: phone() },
  ] });
  const prev = await importWorkbook(admin.id, pvFile, { dryRun: true });
  const st = (i) => prev.rows[i]?.status;
  check("preview lists every row with its status", prev.preview && prev.rows.length === 6 && st(0) === "valid" && st(1) === "exists" && st(2) === "error" && st(3) === "error" && st(4) === "error" && st(5) === "error", JSON.stringify(prev.rows.map((r) => r.status)));
  check("preview counts: 1 valid, 1 already exists, 4 errors", prev.awaiting === 1 && prev.skipped === 1 && prev.failed === 4, JSON.stringify({ awaiting: prev.awaiting, skipped: prev.skipped, failed: prev.failed }));
  check("preview explains each row (already exists / missing service / number in use / duplicate email)", /Already exists/.test(prev.rows[1].messages[0]) && /service/i.test(prev.rows[2].messages.join()) && /already used/.test(prev.rows[3].messages.join()) && /Duplicate/.test(prev.rows[5].messages.join()), JSON.stringify(prev.rows.map((r) => r.messages)));
  check("preview writes nothing", (await counts(pv.ok)).profiles === 0 && (await counts(pv.bad)).profiles === 0);
  const confirmed = await importWorkbook(admin.id, pvFile, { skipInvalid: true });
  check("confirm imports only the valid row; duplicates and errors are left out", confirmed.imported === 1 && (await counts(pv.ok)).profiles === 1 && (await counts(pv.bad)).profiles === 0 && (await counts(pv.dupFile)).profiles === 0 && confirmed.rows[0].status === "imported", JSON.stringify(confirmed.rows.map((r) => r.status)));

  // --- one email, one account: an email that already belongs to a customer login is an error, never a photographer ---
  const custMail = `cust${DOMAIN}`;
  await sql`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', ${custMail}, '', now(), '{"provider":"email","providers":["email"],"role":"customer"}', '{}', now(), now())`;
  const custFile = await workbook({ photographers: [
    { ...base, Email: custMail.toUpperCase(), "Business Name": "BulkTest Cust", Phone: phone() },
    { ...base, Email: `custok${DOMAIN}`, "Business Name": "BulkTest CustOK", Phone: phone() },
  ] });
  const custPrev = await importWorkbook(admin.id, custFile, { dryRun: true });
  check("an email that belongs to a customer account is an error in the check", custPrev.rows[0].status === "error" && /another account/.test(custPrev.rows[0].messages.join()) && custPrev.rows[1].status === "valid", JSON.stringify(custPrev.rows.map((r) => [r.status, r.messages])));
  check("its package row adds no extra confusing error", custPrev.errors.every((e) => e.sheet === "Photographers" && e.row === 2), JSON.stringify(custPrev.errors));
  const custGo = await importWorkbook(admin.id, custFile, { skipInvalid: true });
  check("the customer's email is never made a photographer; the other row is imported", custGo.imported === 1 && (await counts(custMail)).profiles === 0 && (await counts(`custok${DOMAIN}`)).profiles === 1);
  const [{ user_id: bUser }] = await sql`select user_id from public.photographers where email = ${b}`; // read before the transaction: the script has one connection
  const nonAdmin = await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: bUser, role: "authenticated" })}, true)`;
    await tx`set local role authenticated`;
    await tx`select public.admin_existing_emails(array['x@example.com'])`;
  }).then(() => null, (e) => e);
  check("only an admin can look up existing emails", nonAdmin?.code === "42501", nonAdmin?.message);

  // --- row-level errors; one good photographer in the same file still imports ---
  const ok = `ok${DOMAIN}`, e1 = `e1${DOMAIN}`, e2 = `e2${DOMAIN}`, e3 = `e3${DOMAIN}`, e4 = `e4${DOMAIN}`, e5 = `e5${DOMAIN}`, e6 = `e6${DOMAIN}`;
  const dup = phone();
  const bad = await importWorkbook(admin.id, await workbook({
    photographers: [
      { ...base, Email: ok, "Business Name": "BulkTest OK", Phone: phone() },
      { ...base, Email: e1, "Business Name": "BulkTest E1", Phone: phone(), City: "No Such City" },
      { ...base, Email: e2, "Business Name": "BulkTest E2", Phone: "12345" },
      { ...base, Email: e3, "Business Name": "BulkTest E3", Phone: dup },
      { ...base, Email: e4, "Business Name": "BulkTest E4", Phone: dup },
      { ...base, Email: "not-an-email", "Business Name": "BulkTest E-mail", Phone: phone() },
      { ...base, Email: e5, "Business Name": "BulkTest E5", Phone: phone() },
      { ...base, Email: e6, "Business Name": "BulkTest E6", Phone: phone() },
    ],
    services: [{ Email: ok, Service: s1 }, { Email: e6, Service: "No Such Service" }, { Email: e5, Service: s1 }],
    packages: [pkg(ok, s1, "basic"), pkg(e5, s2, "basic"), pkg(e5, s1, "standard", { "Offer Price": "6000" }), pkg(e5, s1, "gold")],
  }), { skipInvalid: true });
  const has = (sheet, row, column) => bad.errors.some((e) => e.sheet === sheet && e.row === row && e.column === column);
  check("unknown city reported (Photographers, row 3, City)", has("Photographers", 3, "City"));
  check("bad phone reported (Photographers, row 4, Phone)", has("Photographers", 4, "Phone"));
  check("phone shared inside the file reported (row 6, Phone)", has("Photographers", 6, "Phone"));
  check("bad email reported (row 7, Email)", has("Photographers", 7, "Email"));
  check("unknown service in the Services cell reported (Photographers, row 9, Services)", has("Photographers", 9, "Services"));
  check("package service not on Services sheet (Packages, row 3)", has("Packages", 3, "Service"));
  check("offer price >= base price (Packages, row 4)", has("Packages", 4, "Offer Price"));
  check("invalid level (Packages, row 5)", has("Packages", 5, "Level"));
  check("errors block only their own photographer: the 2 clean ones import", bad.imported === 2 && (await counts(ok)).packages === 1 && (await counts(e3)).profiles === 1, `imported=${bad.imported}`);
  check("no partial rows for rejected photographers", (await Promise.all([e1, e2, e5, e6].map(counts))).every((x) => x.users + x.profiles + x.services + x.packages === 0));
  check("duplicate phone: first photographer valid, second rejected", (await counts(e3)).profiles === 1 && (await counts(e4)).profiles === 0);

  // --- atomic: failure on the last insert (packages) leaves nothing for that photographer ---
  await sql`create function public.bulk_test_fail() returns trigger language plpgsql as $$ begin if new.inclusions like '%FAILME%' then raise exception 'forced failure'; end if; return new; end $$`;
  await sql`create trigger bulk_test_fail before insert on public.packages for each row execute function public.bulk_test_fail()`;
  const f = `fail${DOMAIN}`, g = `after${DOMAIN}`;
  const atomic = await importWorkbook(admin.id, await workbook({
    photographers: [{ ...base, Email: f, "Business Name": "BulkTest F", Phone: phone() }, { ...base, Email: g, "Business Name": "BulkTest G", Phone: phone() }],
    services: [{ Email: f, Service: s1 }, { Email: g, Service: s1 }],
    packages: [pkg(f, s1, "basic"), pkg(f, s1, "standard", { Inclusions: "FAILME" }), pkg(g, s1, "basic")],
  }));
  const cf = await counts(f);
  check("forced failure: nothing left for the failed photographer (login, profile, services, packages)", cf.users + cf.profiles + cf.services + cf.packages === 0, JSON.stringify(cf));
  check("forced failure: reported, and the next photographer still imported", atomic.imported === 1 && atomic.failed === 1 && (await counts(g)).packages === 1, JSON.stringify(atomic));
  await sql`drop trigger bulk_test_fail on public.packages`;

  // --- limit and timing ---
  const many = Array.from({ length: 100 }, (_, i) => `t${i}${DOMAIN}`);
  const big = await workbook({
    photographers: many.map((m, i) => ({ ...base, Email: m, "Business Name": `BulkTest N${i}`, Phone: phone() })),
    services: many.map((m) => ({ Email: m, Service: s1 })),
    packages: many.flatMap((m) => ["basic", "standard", "premium"].map((l) => pkg(m, s1, l))),
  });
  const t0 = Date.now();
  const r100 = await importWorkbook(admin.id, big);
  const secs = (Date.now() - t0) / 1000;
  console.log(`INFO  100 photographers x 3 packages: ${r100.imported} imported in ${secs.toFixed(1)} s (${r100.errors.length} errors)`);
  check("100 photographers import cleanly", r100.imported === 100 && r100.errors.length === 0, r100.errors[0]?.message);
  const over = await importWorkbook(admin.id, await workbook({ photographers: Array.from({ length: 101 }, (_, i) => ({ ...base, Email: `over${i}${DOMAIN}`, "Business Name": "x", Phone: phone() })) }));
  check("101 photographers rejected before any write", over.imported === 0 && over.errors.length === 1 && (await sql`select count(*)::int n from public.photographers where email like ${"over%" + DOMAIN}`)[0].n === 0);
  check("not an xlsx file is reported", (await importWorkbook(admin.id, Buffer.from("hello"))).errors[0]?.message.includes("xlsx"));

  // --- drafts: imported photographers are drafts until published ---
  const row = async (mail) => (await sql`select id, user_id, status, is_draft from public.photographers where email = ${mail}`)[0];
  const [A, B, C] = [await row(a), await row(b), await row(c)];
  check("imported photographers are flagged as drafts", [A, B, C].every((r) => r.is_draft && r.status === "pending"));
  const publish = (id) => withUser(admin.id, (tx) => publishDraftTx(tx, id)).then((m) => ({ m }), (e) => ({ e }));
  const blocked1 = await publish(B.id);
  const msg1 = blocked1.e?.message ?? "";
  check("approval refused with a list of what is missing", isBlocked(blocked1.e) && /^Cannot approve yet\. Missing: /.test(msg1) && ["Profile photo", "Banner image", "A package with a banner image"].every((x) => msg1.includes(x)) && !/WhatsApp|About text|Smartphones|Instagram/.test(msg1), msg1);
  const [bare] = await sql`insert into public.photographers (user_id, business_name, slug, email) values (gen_random_uuid(), 'BulkTest Bare', ${"bulktest-bare-" + randomInt(1e9)}, ${`bare${DOMAIN}`}) returning id`;
  const bareTry = await withUser(admin.id, (tx) => approvePhotographer(tx, bare.id)).then(() => null, (e) => e);
  check("a bare profile lists every missing mandatory item", isBlocked(bareTry) && ["Phone", "WhatsApp", "State and city", "About text", "Smartphones", "Profile photo", "Banner image", "Instagram link", "An active service", "A package with a banner image"].every((x) => bareTry.message.includes(x)), bareTry?.message);
  check("approval message does not list what is present (name, phone, location, service)", !/Business name|, Phone|State and city|active service/.test(msg1.replace("Missing: ", ", ")), msg1);
  check("refused publish leaves the draft untouched", (await row(b)).status === "pending" && (await row(b)).is_draft);
  await sql`insert into public.package_images (package_id, image_url) select id, 'https://example.invalid/b.webp' from public.packages where photographer_id = ${B.id}`;
  const blocked2 = await publish(B.id);
  check("a package banner alone is not enough: profile fields still missing", isBlocked(blocked2.e) && !/A package with a banner image/.test(blocked2.e.message) && /Profile photo/.test(blocked2.e.message), blocked2.e?.message);
  const complete = async (id) => {
    await sql`update public.photographers set whatsapp = coalesce(whatsapp, phone), about = coalesce(about, 'About'), profile_photo_url = 'https://example.invalid/p.webp', banner_url = 'https://example.invalid/b.webp', instagram_url = 'https://instagram.com/x' where id = ${id}`;
    await sql`insert into public.photographer_phones (photographer_id, model_id) select ${id}, id from public.smartphone_models where status = 'active' limit 1 on conflict do nothing`;
  };
  await complete(B.id);
  const pubB = await publish(B.id);
  check("publish approves and publishes the package with a banner", /1 package live/.test(pubB.m ?? ""), pubB.m ?? pubB.e?.message);
  const nowB = await row(b);
  check("published photographer: approved, no longer a draft", nowB.status === "approved" && nowB.is_draft === false);
  const seenB = await sql.begin(async (tx) => {
    await tx`set local role anon`;
    return (await tx`select count(*)::int n from public.packages k join public.photographers p on p.id = k.photographer_id where p.business_name = 'BulkTest B' and k.status = 'published'`)[0].n;
  });
  check("anonymous visitors now see the published package", seenB === 1, `seen=${seenB}`);
  const twice = await publish(B.id);
  check("publishing twice is refused", twice.e instanceof PublishBlocked);
  await sql`insert into public.package_images (package_id, image_url) select id, 'https://example.invalid/a.webp' from public.packages where photographer_id = ${A.id} and level = 'basic'`;
  await complete(A.id);
  const pubA = await publish(A.id);
  check("only packages with a banner go live; the others stay draft", /1 package live, 2 still draft/.test(pubA.m ?? ""), pubA.m ?? pubA.e?.message);
  await sql`update public.photographers set is_draft = false where id = ${C.id}`;
  check("a normal pending sign-up (not a draft) cannot be published this way", (await publish(C.id)).e instanceof PublishBlocked);
  // The plain Approve button (setPhotographerStatus -> approvePhotographer) is gated the same way; reactivating an inactive one is not.
  const plain = await withUser(admin.id, (tx) => approvePhotographer(tx, C.id)).then(() => null, (e) => e);
  check("Approve on an incomplete pending photographer is refused", isBlocked(plain) && (await row(c)).status === "pending", plain?.message);
  await sql`update public.photographers set status = 'inactive' where email = ${cellOk}`;
  const cellId = (await row(cellOk)).id;
  const reactivated = await withUser(admin.id, (tx) => approvePhotographer(tx, cellId)).then((m) => m, (e) => e);
  check("reactivating an inactive photographer is not blocked", typeof reactivated === "string" && (await row(cellOk)).status === "approved", String(reactivated?.message ?? reactivated));
  const flip = await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: B.user_id, role: "authenticated" })}, true)`;
    await tx`set local role authenticated`;
    await tx`update public.photographers set is_draft = true where id = ${B.id}`;
  }).then(() => null, (e) => e);
  check("a photographer cannot set the draft flag on themselves", flip?.code === "42501", flip?.message);

  // --- archive safety: rejected before anything is unpacked or written ---
  const zipWith = async (files) => { const z = new JSZip(); for (const [n, d] of Object.entries(files)) z.file(n, d); return z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }); };
  const unsafe = async (name, buf, expect) => {
    const t = Date.now();
    const r = await importWorkbook(admin.id, buf);
    check(name, r.imported === 0 && r.errors.length === 1 && expect.test(r.errors[0].message) && Date.now() - t < 5000, `${r.errors[0]?.message} (${Date.now() - t} ms)`);
  };
  const bomb = await zipWith({ "xl/big.xml": Buffer.alloc(60 * 1024 * 1024) });
  console.log(`INFO  bomb file is ${(bomb.length / 1024).toFixed(0)} KB, expands to 60 MB`);
  await unsafe("zip bomb (honest sizes) rejected", bomb, /more data than allowed/);
  const lying = Buffer.from(bomb);
  for (let i = lying.length - 22; i >= 0; i--) if (lying.readUInt32LE(i) === 0x02014b50) lying.writeUInt32LE(100, i + 24); // header claims 100 bytes
  await unsafe("zip bomb with falsified size header rejected", lying, /more data than allowed|corrupt/);
  await unsafe("too many files rejected", await zipWith(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i}.xml`, "x"]))), /too many files/);
  const notBook = await importWorkbook(admin.id, await zipWith({ "readme.txt": "hi" }));
  check("a zip that is not a workbook is reported, not crashed", notBook.imported === 0 && notBook.errors.some((e) => /Photographers/.test(e.message)));

  // --- recovery: a request that stops partway is safe to repeat ---
  const rb = Array.from({ length: 100 }, (_, i) => `rb${i}${DOMAIN}`);
  const rbFile = await workbook({
    photographers: rb.map((m, i) => ({ ...base, Email: m, "Business Name": `BulkTest RB${i}`, Phone: phone() })),
    services: rb.map((m) => ({ Email: m, Service: s1 })),
    packages: rb.flatMap((m) => ["basic", "standard", "premium"].map((l) => pkg(m, s1, l))),
  });
  const part = await importWorkbook(admin.id, rbFile, { budgetMs: 300 });
  check("time budget stops early and reports the rest as not processed", part.imported > 0 && part.deferred > 0 && part.imported + part.deferred === 100 && part.errors.length === 0, JSON.stringify({ imported: part.imported, deferred: part.deferred }));
  const rest = await importWorkbook(admin.id, rbFile);
  check("same file again: finished ones skipped, the rest imported", rest.skipped === part.imported && rest.imported === part.deferred && rest.deferred === 0 && rest.errors.length === 0, JSON.stringify({ skipped: rest.skipped, imported: rest.imported }));
  const whole = async (like) => (await sql`select count(*)::int total, count(*) filter (where svc = 1 and pk = 3)::int complete from (select p.id, (select count(*) from public.photographer_services where photographer_id = p.id) svc, (select count(*) from public.packages where photographer_id = p.id) pk from public.photographers p where p.email like ${like}) x`)[0];
  const rbAll = await whole("rb%" + DOMAIN);
  check("every photographer is complete (1 service, 3 packages), none partial", rbAll.total === 100 && rbAll.complete === 100, JSON.stringify(rbAll));

  // Hard kill of the importing process mid-way (what a platform timeout does).
  const kill = Array.from({ length: 100 }, (_, i) => `kill${i}${DOMAIN}`);
  const killFile = `${tmpdir()}/bulk-import-kill-test.xlsx`;
  writeFileSync(killFile, await workbook({
    photographers: kill.map((m, i) => ({ ...base, Email: m, "Business Name": `BulkTest K${i}`, Phone: phone() })),
    services: kill.map((m) => ({ Email: m, Service: s1 })),
    packages: kill.flatMap((m) => ["basic", "standard", "premium"].map((l) => pkg(m, s1, l))),
  }));
  const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), "--child", killFile], { stdio: "ignore" });
  const exited = new Promise((r) => child.on("exit", r));
  let seen = 0;
  for (let i = 0; i < 3000 && seen < 5; i++) { seen = (await sql`select count(*)::int n from public.photographers where email like ${"kill%" + DOMAIN}`)[0].n; await new Promise((r) => setTimeout(r, 10)); }
  child.kill("SIGKILL");
  await exited;
  await new Promise((r) => setTimeout(r, 500)); // let the database notice the dropped connection
  rmSync(killFile, { force: true });
  const afterKill = await whole("kill%" + DOMAIN);
  const logins = (await sql`select count(*)::int n from auth.users where email like ${"kill%" + DOMAIN}`)[0].n;
  console.log(`INFO  process killed after ${afterKill.total} of 100 photographers were committed`);
  check("killed mid-import: some committed, not all", afterKill.total >= 5 && afterKill.total < 100, JSON.stringify(afterKill));
  check("killed mid-import: no partial photographer and no orphan login", afterKill.complete === afterKill.total && logins === afterKill.total, JSON.stringify({ ...afterKill, logins }));
  const again = await importWorkbook(admin.id, await workbook({
    photographers: kill.map((m, i) => ({ ...base, Email: m, "Business Name": `BulkTest K${i}`, Phone: phone() })),
    services: kill.map((m) => ({ Email: m, Service: s1 })),
    packages: kill.flatMap((m) => ["basic", "standard", "premium"].map((l) => pkg(m, s1, l))),
  }));
  const killAll = await whole("kill%" + DOMAIN);
  check("re-upload after kill: finished skipped, remaining imported, nothing failed", again.skipped === afterKill.total && again.imported === 100 - afterKill.total && again.failed === 0 && again.errors.length === 0, JSON.stringify({ skipped: again.skipped, imported: again.imported, errors: again.errors.slice(0, 2) }));
  check("after re-upload all 100 are complete", killAll.total === 100 && killAll.complete === 100, JSON.stringify(killAll));
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await cleanup();
  const [left] = await sql`select count(*)::int n from public.photographers where email like ${"%" + DOMAIN}`;
  check("test rows removed", left.n === 0);
  await sql.end();
}
console.log(failed ? `\n${failed} FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
