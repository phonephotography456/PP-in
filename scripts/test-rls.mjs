// Direct-database attack matrix: what anon / customer / photographer / admin can do when they bypass the app and talk to
// Postgres the way PostgREST does (SET ROLE anon|authenticated + request.jwt.claims). One transaction, always rolled back;
// all fixtures are created inside it, so no existing data is read or changed.
//   node scripts/test-rls.mjs
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
class Rollback extends Error {}
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? " – " + extra : ""}`); if (!ok) failed++; };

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
    // `expect`: when given, the refusal must be this error (not some unrelated failure).
    const denied = async (name, q, expect) => { const r = await attempt(q); check(name, expect ? expect.test(r.err ?? "") : !!r.err || r.rows === 0, r.err ?? `affected ${r.rows}`); };
    const allowed = async (name, q) => { const r = await attempt(q); check(name, !r.err && r.rows > 0, r.err ?? `affected ${r.rows}`); };

    // ---- fixtures (as postgres) ----
    const user = async (email, role, meta = {}) => (await tx`insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (gen_random_uuid(), ${email}, ${tx.json({ role })}, ${tx.json(meta)}) returning id`)[0].id;
    const admin = await user("rls-admin@test.invalid", "admin");
    const cust = await user("rls-cust@test.invalid", "customer", { full_name: "Cust" });
    const uA = await user("rls-a@test.invalid", "photographer");
    const uB = await user("rls-b@test.invalid", "photographer");
    const [svc] = await tx`insert into services (name, slug) values ('RLS Svc', 'rls-svc-zz') returning id`;
    const [off] = await tx`insert into services (name, slug, status) values ('RLS Off', 'rls-off-zz', 'inactive') returning id`;
    let phones = 0;
    const ph = async (u, slug, status) => (await tx`insert into photographers (user_id, business_name, slug, status, email, phone) values (${u}, ${slug}, ${slug}, ${status}, ${slug + "@test.invalid"}, ${"+91" + String(++phones).padStart(10, "0")}) returning id`)[0].id;
    const A = await ph(uA, "rls-a-zz", "approved");
    const B = await ph(uB, "rls-b-zz", "approved");
    const uP = await user("rls-p@test.invalid", "photographer");
    const P = await ph(uP, "rls-p-zz", "pending");
    for (const p of [A, B]) await tx`insert into photographer_services (photographer_id, service_id) values (${p}, ${svc.id})`;
    const pkg = async (p, level, status) => {
      const [r] = await tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price, inclusions, status) values (${p}, ${svc.id}, ${level}, ${level}, 2500, 3000, 2500, 'x', 'draft') returning id`;
      await tx`insert into package_images (package_id, image_url) values (${r.id}, 'https://example.invalid/x.webp')`;
      if (status !== "draft") await tx`update packages set status = ${status} where id = ${r.id}`;
      return r.id;
    };
    const aPub = await pkg(A, "basic", "published");
    const aDraft = await pkg(A, "standard", "draft");
    const aInactive = await pkg(A, "premium", "inactive");
    const bPub = await pkg(B, "basic", "published");
    const [segA] = await tx`insert into portfolio_segments (photographer_id, name, slug) values (${A}, 'S', 's') returning id`;
    const [imgA] = await tx`insert into portfolio_images (segment_id, image_url, status) values (${segA.id}, 'https://example.invalid/p.webp', 'pending_review') returning id`;
    const [segB] = await tx`insert into portfolio_segments (photographer_id, name, slug) values (${B}, 'S', 's') returning id`;
    const [revPending] = await tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${B}, ${svc.id}, ${bPub}, 1, 'pending') returning id`;
    const cust2 = await user("rls-cust2@test.invalid", "customer", { full_name: "Cust2" });
    const [revApprovedB] = await tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust2}, ${B}, ${svc.id}, ${bPub}, 2, 'approved') returning id`;
    // Review-history fixtures: photographer A, second service, one published package per review state.
    const [svcR] = await tx`insert into services (name, slug) values ('RLS Rev', 'rls-rev-zz') returning id`;
    await tx`insert into photographer_services (photographer_id, service_id) values (${A}, ${svcR.id})`;
    const rpkg = async (level, reviewStatus) => {
      const [r] = await tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price, inclusions, status) values (${A}, ${svcR.id}, ${level}, ${level}, 2500, 3000, 2500, 'x', 'draft') returning id`;
      await tx`insert into package_images (package_id, image_url) values (${r.id}, 'https://example.invalid/r.webp')`;
      await tx`update packages set status = 'published' where id = ${r.id}`;
      await tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${A}, ${svcR.id}, ${r.id}, 1, ${reviewStatus})`;
      return r.id;
    };
    const rApproved = await rpkg("basic", "approved");
    const rPending = await rpkg("standard", "pending");
    const rRejected = await rpkg("premium", "rejected");
    // CMS fixtures: one draft and one published row per table.
    const [blogDraft] = await tx`insert into blog_posts (title, slug, status) values ('RLS draft', 'rls-blog-draft-zz', 'draft') returning id`;
    const [blogPub] = await tx`insert into blog_posts (title, slug, status) values ('RLS pub', 'rls-blog-pub-zz', 'published') returning id`;
    const [lpDraft] = await tx`insert into landing_pages (name, slug, status) values ('RLS draft', 'rls-lp-draft-zz', 'draft') returning id`;
    const [lpPub] = await tx`insert into landing_pages (name, slug, status) values ('RLS pub', 'rls-lp-pub-zz', 'published') returning id`;
    const CMS = ["blog_posts", "landing_pages"];

    // ---- CMS table privileges (catalog, independent of RLS) ----
    const PRIVS = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "TRIGGER", "REFERENCES", "MAINTAIN"];
    const EXPECTED = { anon: ["SELECT"], authenticated: ["SELECT", "INSERT", "UPDATE", "DELETE"] };
    for (const t of CMS) {
      for (const [role, want] of Object.entries(EXPECTED)) {
        const have = [];
        for (const p of PRIVS) if ((await tx`select has_table_privilege(${role}, ${"public." + t}, ${p}) ok`)[0].ok) have.push(p);
        check(`privileges: ${role} on ${t} = ${want.join(",")}`, have.join(",") === want.join(","), have.join(","));
      }
      const pub = await tx`select privilege_type from aclexplode((select relacl from pg_class where oid = ${"public." + t}::regclass)) where grantee = 0`;
      check(`privileges: PUBLIC has none on ${t}`, pub.length === 0, pub.map((r) => r.privilege_type).join(","));
    }
    // review_package_is_public (SECURITY DEFINER): only the customer review insert policy calls it.
    const RPIP = "public.review_package_is_public(uuid, uuid, uuid)";
    for (const [role, want] of [["anon", false], ["authenticated", true], ["service_role", true]]) {
      const ok = (await tx`select has_function_privilege(${role}, ${RPIP}, 'EXECUTE') ok`)[0].ok;
      check(`privileges: ${role} ${want ? "can" : "cannot"} execute review_package_is_public`, ok === want, String(ok));
    }
    const rpipPublic = await tx`select 1 from aclexplode((select proacl from pg_proc where oid = ${RPIP}::regprocedure)) where grantee = 0`;
    check("privileges: PUBLIC cannot execute review_package_is_public", rpipPublic.length === 0);

    // ---- anon ----
    await as(null);
    check("anon: pending photographer hidden", (await tx`select 1 from photographers where id = ${P}`).length === 0);
    check("anon: approved photographer visible", (await tx`select 1 from photographers where id = ${A}`).length === 1);
    await denied("anon: photographers.user_id not readable", () => tx`select user_id from photographers`);
    await denied("anon: service_reviews.reviewer_user_id not readable", () => tx`select reviewer_user_id from service_reviews`);
    await denied("anon: photographers.email not readable", () => tx`select email from photographers`);
    await denied("anon: service_reviews.reviewed_by not readable", () => tx`select reviewed_by from service_reviews`);
    await denied("anon: app_private.rate_limits not reachable", () => tx`select * from app_private.rate_limits`);
    check("anon: draft/inactive packages hidden", (await tx`select 1 from packages where id in (${aDraft}, ${aInactive})`).length === 0);
    check("anon: pending portfolio image hidden", (await tx`select 1 from portfolio_images where id = ${imgA.id}`).length === 0);
    check("anon: pending review hidden", (await tx`select 1 from service_reviews where id = ${revPending.id}`).length === 0);
    await denied("anon: insert review", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${A}, ${svc.id}, ${aPub}, 5, 'approved')`);
    await denied("anon: update services", () => tx`update services set name = 'pwn' where id = ${svc.id}`);
    await denied("anon: rpc admin_reviewer_emails", () => tx`select * from admin_reviewer_emails(array[${cust}]::uuid[])`);
    await denied("anon: read auth.users", () => tx`select email from auth.users`);
    await denied("anon: truncate", () => tx`truncate service_reviews`);
    check("anon: draft blog post hidden", (await tx`select 1 from blog_posts where id = ${blogDraft.id}`).length === 0);
    check("anon: published blog post visible", (await tx`select 1 from blog_posts where id = ${blogPub.id}`).length === 1);
    check("anon: draft landing page hidden", (await tx`select 1 from landing_pages where id = ${lpDraft.id}`).length === 0);
    check("anon: published landing page visible", (await tx`select 1 from landing_pages where id = ${lpPub.id}`).length === 1);
    const NOPRIV = /permission denied/;
    await denied("anon: insert blog post", () => tx`insert into blog_posts (title, slug) values ('x', 'rls-anon-zz')`, NOPRIV);
    await denied("anon: update blog post", () => tx`update blog_posts set title = 'pwn' where id = ${blogPub.id}`, NOPRIV);
    await denied("anon: delete blog post", () => tx`delete from blog_posts where id = ${blogPub.id}`, NOPRIV);
    await denied("anon: insert landing page", () => tx`insert into landing_pages (name, slug) values ('x', 'rls-anon-zz')`, NOPRIV);
    await denied("anon: update landing page", () => tx`update landing_pages set name = 'pwn' where id = ${lpPub.id}`, NOPRIV);
    await denied("anon: delete landing page", () => tx`delete from landing_pages where id = ${lpPub.id}`, NOPRIV);
    for (const t of CMS) await denied(`anon: truncate ${t}`, () => tx.unsafe(`truncate public.${t}`), NOPRIV);
    await denied("anon: rpc review_package_is_public", () => tx`select review_package_is_public(${B}, ${svc.id}, ${bPub})`, NOPRIV);

    // ---- customer ----
    await as(cust);
    await denied("customer: insert pending review (0049: publishes straight away)", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${A}, ${svc.id}, ${aPub}, 5, 'pending')`);
    await denied("customer: insert review as someone else", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${uA}, ${A}, ${svc.id}, ${aPub}, 5, 'pending')`);
    await denied("customer: review a draft package", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${A}, ${svc.id}, ${aDraft}, 5, 'pending')`);
    await allowed("customer: insert own approved review", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${cust}, ${A}, ${svc.id}, ${aPub}, 5, 'approved')`);
    await denied("customer: approve own review", () => tx`update service_reviews set status = 'approved' where reviewer_user_id = ${cust}`);
    await denied("customer: delete own review", () => tx`delete from service_reviews where reviewer_user_id = ${cust}`);
    await denied("customer: create photographer profile", () => tx`insert into photographers (user_id, business_name, slug, status) values (${cust}, 'x', 'rls-cust-zz', 'approved')`);
    await denied("customer: edit master data", () => tx`update services set name = 'pwn'`);
    await denied("customer: edit homepage", () => tx`insert into homepage_banners (image_url) values ('https://x.invalid/a.webp')`);
    await denied("customer: rpc admin_reviewer_emails", () => tx`select * from admin_reviewer_emails(array[${cust}]::uuid[])`);
    check("customer: pending photographer hidden", (await tx`select 1 from photographers where id = ${P}`).length === 0);
    check("customer: no photographer email / user_id readable", (await tx`select email, user_id from photographers where id in (${A}, ${B}, ${P})`).length === 0);
    check("customer: other reviewers' user ids not readable", (await tx`select reviewer_user_id from service_reviews where id = ${revApprovedB.id}`).length === 0);
    check("customer: own reviews still readable", (await tx`select 1 from service_reviews where reviewer_user_id = ${cust}`).length > 0);
    check("customer: draft CMS content hidden", (await tx`select 1 from blog_posts where id = ${blogDraft.id} union all select 1 from landing_pages where id = ${lpDraft.id}`).length === 0);
    const NORLS = /row-level security/;
    await denied("customer: insert blog post", () => tx`insert into blog_posts (title, slug) values ('x', 'rls-cust-zz')`, NORLS);
    await denied("customer: update blog post", () => tx`update blog_posts set title = 'pwn' where id = ${blogPub.id}`);
    await denied("customer: delete blog post", () => tx`delete from blog_posts where id = ${blogPub.id}`);
    await denied("customer: insert landing page", () => tx`insert into landing_pages (name, slug) values ('x', 'rls-cust-zz')`, NORLS);
    await denied("customer: update landing page", () => tx`update landing_pages set name = 'pwn' where id = ${lpPub.id}`);
    await denied("customer: delete landing page", () => tx`delete from landing_pages where id = ${lpPub.id}`);
    for (const t of CMS) await denied(`customer: truncate ${t}`, () => tx.unsafe(`truncate public.${t}`), NOPRIV);

    // ---- photographer A ----
    await as(uA);
    await denied("photographer: edit other's profile", () => tx`update photographers set about = 'pwn' where id = ${B}`);
    await denied("photographer: change own status", () => tx`update photographers set status = 'inactive' where id = ${A}`);
    await denied("photographer: change own user_id", () => tx`update photographers set user_id = ${uB} where id = ${A}`);
    await denied("photographer: delete own profile", () => tx`delete from photographers where id = ${A}`);
    await denied("photographer: publish own draft", () => tx`update packages set status = 'published' where id = ${aDraft}`);
    await denied("photographer: insert published package", () => tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price, inclusions, status) values (${A}, ${svc.id}, 'basic', 'x', 2500, 3000, 2500, 'x', 'published')`);
    await denied("photographer: reactivate admin-inactive package", () => tx`update packages set status = 'draft' where id = ${aInactive}`);
    await denied("photographer: delete admin-inactive package", () => tx`delete from packages where id = ${aInactive}`, /Deactivated packages/);
    await denied("photographer: price below minimum", () => tx`update packages set offer_price = 100, price = 100 where id = ${aDraft}`);
    await denied("photographer: edit other's package", () => tx`update packages set inclusions = 'pwn' where id = ${bPub}`);
    await denied("photographer: delete other's package", () => tx`delete from packages where id = ${bPub}`);
    await denied("photographer: add image to other's package", () => tx`insert into package_images (package_id, image_url) values (${bPub}, 'https://x.invalid/a.webp')`);
    await denied("photographer: approve own portfolio image", () => tx`update portfolio_images set status = 'approved' where id = ${imgA.id}`);
    await denied("photographer: insert approved portfolio image", () => tx`insert into portfolio_images (segment_id, image_url, status) values (${segA.id}, 'https://x.invalid/a.webp', 'approved')`);
    await denied("photographer: add image to other's segment", () => tx`insert into portfolio_images (segment_id, image_url, status) values (${segB.id}, 'https://x.invalid/a.webp', 'pending_review')`);
    await denied("photographer: offer inactive service", () => tx`insert into photographer_services (photographer_id, service_id) values (${A}, ${off.id})`);
    await denied("photographer: moderate reviews", () => tx`update service_reviews set status = 'rejected' where photographer_id = ${A}`);
    await denied("photographer: delete reviews", () => tx`delete from service_reviews where photographer_id = ${A}`);
    await denied("photographer: write a review", () => tx`insert into service_reviews (reviewer_user_id, photographer_id, service_id, package_id, rating, status) values (${uA}, ${B}, ${svc.id}, ${bPub}, 5, 'pending')`);
    check("photographer: other's pending profile hidden", (await tx`select 1 from photographers where id = ${P}`).length === 0);
    check("photographer: pending reviews of self hidden", (await tx`select 1 from service_reviews where status = 'pending' and photographer_id = ${A}`).length === 0);
    await denied("photographer: edit master data", () => tx`update services set name = 'pwn'`);
    check("photographer: other photographer's email / user_id not readable", (await tx`select email, user_id from photographers where id = ${B}`).length === 0);
    check("photographer: own email / user_id readable", (await tx`select email, user_id from photographers where id = ${A}`).length === 1);
    check("photographer: reviewer user ids of own approved reviews not readable", (await tx`select reviewer_user_id from service_reviews where photographer_id = ${A}`).length === 0);
    await denied("photographer: delete package with an approved review", () => tx`delete from packages where id = ${rApproved}`, /has customer reviews/);
    await denied("photographer: delete package with a pending review", () => tx`delete from packages where id = ${rPending}`, /has customer reviews/);
    await denied("photographer: remove service whose packages have reviews (cascade)", () => tx`delete from photographer_services where photographer_id = ${A} and service_id = ${svcR.id}`, /has customer reviews/);
    check("photographer: approved + pending reviews survive", (await (async () => { await tx`reset role`; const n = (await tx`select count(*)::int n from service_reviews where package_id in (${rApproved}, ${rPending})`)[0].n; await as(uA); return n; })()) === 2);
    await allowed("photographer: delete package whose only review was rejected", () => tx`delete from packages where id = ${rRejected}`);
    check("photographer: draft CMS content hidden", (await tx`select 1 from blog_posts where id = ${blogDraft.id} union all select 1 from landing_pages where id = ${lpDraft.id}`).length === 0);
    await denied("photographer: insert blog post", () => tx`insert into blog_posts (title, slug) values ('x', 'rls-ph-zz')`, NORLS);
    await denied("photographer: update landing page", () => tx`update landing_pages set name = 'pwn' where id = ${lpPub.id}`);
    await denied("photographer: delete blog post", () => tx`delete from blog_posts where id = ${blogPub.id}`);

    // ---- owner reads / writes of own rows, and nobody else's unpublished rows (0056 policies) ----
    await as(uA);
    check("owner: own draft + inactive packages readable", (await tx`select 1 from packages where id in (${aDraft}, ${aInactive})`).length === 2);
    check("owner: own pending portfolio image readable", (await tx`select 1 from portfolio_images where id = ${imgA.id}`).length === 1);
    check("owner: own package images readable", (await tx`select 1 from package_images where package_id = ${aDraft}`).length === 1);
    await allowed("owner: edit own draft package", () => tx`update packages set inclusions = 'y' where id = ${aDraft}`);
    await allowed("owner: add portfolio image to own segment", () => tx`insert into portfolio_images (segment_id, image_url, status) values (${segA.id}, 'https://x.invalid/own.webp', 'pending_review')`);
    await as(uB);
    check("other photographer: A's draft package hidden", (await tx`select 1 from packages where id = ${aDraft}`).length === 0);
    check("other photographer: A's pending image and draft package image hidden", (await tx`select 1 from portfolio_images where id = ${imgA.id} union all select 1 from package_images where package_id = ${aDraft}`).length === 0);
    // Category service limit (0050) still applies to visitors when one is set.
    await tx`reset role`;
    await tx`update photographer_category_limits set max_services = 1`;
    await as(null);
    check("anon: service limit hides packages beyond it", (await tx`select distinct service_id from packages where photographer_id = ${A}`).length === 1);
    check("anon: service limit hides services beyond it", (await tx`select 1 from photographer_services where photographer_id = ${A}`).length === 1);
    await tx`reset role`;
    await tx`update photographer_category_limits set max_services = null`;

    await as(uP);
    check("pending photographer: own profile readable", (await tx`select 1 from photographers where id = ${P}`).length === 1);
    await denied("pending photographer: approve self", () => tx`update photographers set status = 'approved' where id = ${P}`);

    // ---- admin ----
    await as(admin);
    await allowed("admin: publish package", () => tx`update packages set status = 'published' where id = ${aInactive}`);
    await allowed("admin: approve review", () => tx`update service_reviews set status = 'approved' where id = ${revPending.id}`);
    await allowed("admin: read reviewer emails", () => tx`select * from admin_reviewer_emails(array[${cust}]::uuid[])`);
    check("admin: reads every photographer's email / user_id", (await tx`select email, user_id from photographers where id in (${A}, ${B}, ${P})`).length === 3);
    await allowed("admin: may still delete a package with reviews", () => tx`delete from packages where id = ${rApproved}`);
    check("admin: sees draft CMS content", (await tx`select 1 from blog_posts where id = ${blogDraft.id} union all select 1 from landing_pages where id = ${lpDraft.id}`).length === 2);
    await allowed("admin: insert blog post", () => tx`insert into blog_posts (title, slug) values ('x', 'rls-admin-zz') returning id`);
    await allowed("admin: update blog post", () => tx`update blog_posts set title = 'edited' where id = ${blogDraft.id}`);
    await allowed("admin: delete blog post", () => tx`delete from blog_posts where id = ${blogPub.id}`);
    await allowed("admin: insert landing page", () => tx`insert into landing_pages (name, slug) values ('x', 'rls-admin-zz') returning id`);
    await allowed("admin: update landing page", () => tx`update landing_pages set name = 'edited' where id = ${lpDraft.id}`);
    await allowed("admin: delete landing page", () => tx`delete from landing_pages where id = ${lpPub.id}`);
    for (const t of CMS) await denied(`admin: truncate ${t} (no privilege)`, () => tx.unsafe(`truncate public.${t}`), NOPRIV);
    // anon (public site) still sees approved reviews and approved photographers after the policy change
    await as(null);
    check("anon: approved review of B still public", (await tx`select 1 from service_reviews where id = ${revApprovedB.id}`).length === 1);
    check("anon: approved photographers still public", (await tx`select 1 from photographers where id in (${A}, ${B})`).length === 2);

    // ---- locked (rejected / inactive) photographers, and a photographer account without a profile ----
    await tx`reset role`;
    const uRej = await user("rls-rej@test.invalid", "photographer");
    const uOff = await user("rls-off@test.invalid", "photographer");
    const uNone = await user("rls-none@test.invalid", "photographer");
    const REJ = await ph(uRej, "rls-rej-zz", "rejected");
    const OFF = await ph(uOff, "rls-inactive-zz", "inactive");
    const [model] = await tx`select id from smartphone_models where status = 'active' limit 1`;
    for (const [label, uid, id] of [["rejected", uRej, REJ], ["inactive", uOff, OFF]]) {
      await as(uid);
      check(`${label}: own profile readable`, (await tx`select 1 from photographers where id = ${id}`).length === 1);
      await denied(`${label}: cannot reactivate self`, () => tx`update photographers set status = 'approved' where id = ${id}`);
      await denied(`${label}: cannot add a service`, () => tx`insert into photographer_services (photographer_id, service_id) values (${id}, ${svc.id})`);
      await denied(`${label}: cannot add a phone`, () => tx`insert into photographer_phones (photographer_id, model_id) values (${id}, ${model.id})`);
      await denied(`${label}: cannot add a portfolio segment`, () => tx`insert into portfolio_segments (photographer_id, name, slug) values (${id}, 'x', 'x')`);
      check(`${label}: sees no unpublished rows of others`, (await tx`select 1 from packages where id = ${aDraft}`).length === 0);
      await as(null);
      check(`anon: ${label} photographer hidden`, (await tx`select 1 from photographers where id = ${id}`).length === 0);
    }
    await as(uNone);
    check("no profile: no unpublished rows visible", (await tx`select 1 from packages where id = ${aDraft} union all select 1 from portfolio_images where id = ${imgA.id}`).length === 0);
    await denied("no profile: add package for another", () => tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price) values (${B}, ${svc.id}, 'premium', 'x', 2500, 3000, 2500)`);
    await denied("no profile: add segment for another", () => tx`insert into portfolio_segments (photographer_id, name, slug) values (${A}, 'x', 'x2')`);
    await denied("no profile: my reviews page is empty", () => tx`select * from my_photographer_reviews_page(10, 0)`);

    // ---- another photographer's child rows ----
    await as(uB);
    await denied("cross: add phone to A", () => tx`insert into photographer_phones (photographer_id, model_id) values (${A}, ${model.id})`);
    await denied("cross: add segment to A", () => tx`insert into portfolio_segments (photographer_id, name, slug) values (${A}, 'x', 'x3')`);
    await denied("cross: add service to A", () => tx`insert into photographer_services (photographer_id, service_id) values (${A}, ${off.id})`);
    await denied("cross: delete A's portfolio image", () => tx`delete from portfolio_images where id = ${imgA.id}`);
    await denied("cross: delete A's portfolio segment", () => tx`delete from portfolio_segments where id = ${segA.id}`);
    await denied("cross: delete A's package image", () => tx`delete from package_images where package_id = ${aDraft}`);
    await denied("cross: delete A's service", () => tx`delete from photographer_services where photographer_id = ${A}`);
    await denied("cross: edit A's package image", () => tx`update package_images set image_url = 'https://x.invalid/pwn' where package_id = ${aDraft}`);

    // ---- owner deletes clean up their child rows ----
    await as(uA);
    await allowed("owner: delete own draft package", () => tx`delete from packages where id = ${aDraft}`);
    await tx`reset role`;
    check("owner delete: package images removed with it", (await tx`select 1 from package_images where package_id = ${aDraft}`).length === 0);
    await as(uB);
    await tx`reset role`;
    const [bImgs] = await tx`select count(*)::int n from packages where photographer_id = ${B}`;
    check("fixture: B still has its package", bImgs.n === 1);

    // ---- contact leads / messages, site settings, team, sponsored, ranking, category limits ----
    await tx`insert into contact_leads (photographer_id, channel, dedup_key) values (${A}, 'call', ${"a".repeat(64)})`;
    await tx`insert into site_settings (key, value) values ('rls-zz', 'v')`;
    await tx`insert into team_members (name, role, is_active) values ('RLS on', 'editor', true), ('RLS off', 'editor', false)`;
    await tx`insert into sponsored_placements (photographer_id, starts_at, ends_at) values (${A}, now() - interval '1 day', now() + interval '1 day'), (${B}, now() + interval '2 day', now() + interval '3 day')`;
    await as(null);
    await denied("anon: read contact leads", () => tx`select 1 from contact_leads`);
    await denied("anon: insert contact lead", () => tx`insert into contact_leads (photographer_id, channel, dedup_key) values (${A}, 'call', ${"b".repeat(64)})`);
    check("anon: may send a contact message", !(await attempt(() => tx`insert into contact_messages (name, email, subject, message) values ('n', 'n@test.invalid', 's', 'm')`)).err);
    await denied("anon: send a message already marked read", () => tx`insert into contact_messages (name, email, subject, message, is_read) values ('n', 'n@test.invalid', 's', 'm', true)`);
    await denied("anon: read contact messages", () => tx`select 1 from contact_messages`);
    check("anon: site settings readable", (await tx`select 1 from site_settings where key = 'rls-zz'`).length === 1);
    check("anon: only active team members", (await tx`select 1 from team_members where name like 'RLS %'`).length === 1);
    check("anon: only running sponsored placements", (await tx`select 1 from sponsored_placements where photographer_id in (${A}, ${B})`).length === 1);
    await denied("anon: read ranking rules", () => tx`select 1 from ranking_rules`);
    await denied("anon: write package rank", () => tx`update package_rank set position = 1`);
    await denied("anon: run the rank job", () => tx`select process_package_rank()`, /permission denied/);
    await denied("anon: read the rank queue", () => tx`select 1 from app_private.rank_queue`, /permission denied/);
    await denied("anon: my reviews page", () => tx`select * from my_photographer_reviews_page(10, 0)`, /permission denied/);
    for (const [who, uid] of [["customer", cust], ["photographer", uA]]) {
      await as(uid);
      await denied(`${who}: read contact leads`, () => tx`select 1 from contact_leads`);
      await denied(`${who}: read contact messages`, () => tx`select 1 from contact_messages`);
      await denied(`${who}: edit contact message`, () => tx`update contact_messages set is_read = true`);
      await denied(`${who}: edit site settings`, () => tx`update site_settings set value = 'pwn' where key = 'rls-zz'`);
      await denied(`${who}: add site setting`, () => tx`insert into site_settings (key, value) values ('rls-pwn', 'x')`);
      await denied(`${who}: add team member`, () => tx`insert into team_members (name, role) values ('pwn', 'editor')`);
      await denied(`${who}: delete team member`, () => tx`delete from team_members where name like 'RLS %'`);
      await denied(`${who}: add sponsored placement`, () => tx`insert into sponsored_placements (photographer_id, starts_at, ends_at) values (${A}, now(), now() + interval '1 day')`);
      await denied(`${who}: delete sponsored placement`, () => tx`delete from sponsored_placements`);
      await denied(`${who}: edit ranking rules`, () => tx`update ranking_rules set priority = 9`);
      await denied(`${who}: write package rank`, () => tx`update package_rank set position = 1`);
      await denied(`${who}: edit category limits`, () => tx`update photographer_category_limits set max_services = 1`);
      await denied(`${who}: run the rank job`, () => tx`select process_package_rank()`, /permission denied/);
    }
    await as(cust);
    await denied("customer: change own review's rating", () => tx`update service_reviews set rating = 5 where reviewer_user_id = ${cust}`);
    await denied("customer: my photographer reviews page", () => tx`select * from my_photographer_reviews_page(10, 0)`, /Not authorized/);
    await as(uB);
    check("photographer: reviews page lists own approved reviews only", (await tx`select id from my_photographer_reviews_page(100, 0)`).length === (await tx`select id from my_photographer_reviews()`).length);
    check("photographer: reviews page honours limit and offset", (await tx`select id from my_photographer_reviews_page(1, 0)`).length === 1 && (await tx`select id from my_photographer_reviews_page(10, 1000)`).length === 0);
    await as(admin);
    check("admin: reads contact leads and messages", (await tx`select 1 from contact_leads where photographer_id = ${A}`).length === 1 && (await tx`select 1 from contact_messages`).length > 0);
    await allowed("admin: edit site settings", () => tx`update site_settings set value = 'x' where key = 'rls-zz'`);
    await allowed("admin: edit team", () => tx`update team_members set name = 'RLS on 2' where name = 'RLS on'`);
    await allowed("admin: edit ranking rules", () => tx`update ranking_rules set priority = priority`);
    await allowed("admin: edit category limits", () => tx`update photographer_category_limits set max_services = max_services`);
    check("admin: sees every sponsored placement", (await tx`select 1 from sponsored_placements where photographer_id in (${A}, ${B})`).length === 2);
    throw new Rollback();
  });
} catch (e) {
  if (!(e instanceof Rollback)) { console.error(e); failed++; }
}
await sql.end();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
