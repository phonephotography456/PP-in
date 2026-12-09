// Phase 4 database invariants (migrations 0041, 0042 and the privilege model). One transaction, always rolled back;
// all fixtures are created inside it. Run against a disposable database only.
//   node scripts/test-database.mjs
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
class Rollback extends Error {}
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : " – " + extra}`); if (!ok) failed++; };
const none = (name, rows) => check(name, rows.length === 0, JSON.stringify(rows));

try {
  await sql.begin(async (tx) => {
    none("every public table has RLS enabled", await tx`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relrowsecurity`);
    none("every public table and function is owned by postgres", await tx`
      select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p','S','v') and pg_get_userbyid(relowner) <> 'postgres'
      union all select proname from pg_proc where pronamespace = 'public'::regnamespace and pg_get_userbyid(proowner) <> 'postgres'`);
    none("anon can only SELECT; authenticated cannot TRUNCATE / TRIGGER / REFERENCES", await tx`
      select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public'
      and ((grantee in ('anon','PUBLIC') and privilege_type <> 'SELECT') or (grantee = 'authenticated' and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')))`);
    none("anon cannot read private columns", await tx`
      select table_name, column_name from information_schema.column_privileges where table_schema = 'public' and grantee = 'anon'
      and column_name in ('user_id','reviewer_user_id','email','reviewed_by','onboarding_completed','submitted_at','approved_at')
      and not (table_name = 'service_reviews' and column_name = 'submitted_at')`);
    none("no index is a leading-column duplicate of another", await tx`
      select a.indexrelid::regclass::text as redundant, b.indexrelid::regclass::text as covered_by
      from pg_index a join pg_index b on a.indrelid = b.indrelid and a.indexrelid <> b.indexrelid
      join pg_class c on c.oid = a.indrelid and c.relnamespace = 'public'::regnamespace
      where not a.indisunique and a.indpred is null and b.indpred is null and a.indexprs is null and b.indexprs is null
      and (b.indkey::text || ' ') like (a.indkey::text || ' %')`);

    // ---- DB-023: photographer deletion ----
    const [admin] = await tx`insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'db-admin-t@test.invalid', '{"role":"admin"}') returning id`;
    const [svc] = await tx`insert into services (name, slug) values ('DB Svc', 'db-svc-zz') returning id`;
    const [p] = await tx`insert into photographers (user_id, business_name, slug, status) values (gen_random_uuid(), 'D', 'db-del-zz', 'approved') returning id`;
    await tx`insert into photographer_services (photographer_id, service_id) values (${p.id}, ${svc.id})`;
    const [pk] = await tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price) values (${p.id}, ${svc.id}, 'basic', 'n', 5000, 5000, 5000) returning id`;
    await tx`insert into package_images (package_id, image_url) values (${pk.id}, 'https://example.invalid/x.webp')`;
    await tx`update packages set status = 'published' where id = ${pk.id}`;
    const [seg] = await tx`insert into portfolio_segments (photographer_id, name, slug) values (${p.id}, 's', 'db-svc-zz') returning id`;
    await tx`insert into portfolio_images (segment_id, image_url) values (${seg.id}, 'https://example.invalid/y.webp')`;
    await tx`insert into service_reviews (photographer_id, service_id, package_id, reviewer_user_id, rating) values (${p.id}, ${svc.id}, ${pk.id}, ${admin.id}, 5)`;

    const [fn] = await tx`select prosrc, prosecdef, proconfig::text as cfg from pg_proc where oid = 'public.cascade_photographer_deletion()'::regprocedure`;
    check("photographer deletion: no ALTER TABLE, still SECURITY DEFINER with pinned search_path", !/alter table/i.test(fn.prosrc) && fn.prosecdef && fn.cfg.includes("search_path"));
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: admin.id, role: "authenticated" })}, true)`;
    await tx`set local role authenticated`;
    const gone = await tx`delete from photographers where id = ${p.id}`;
    await tx`reset role`;
    const [left] = await tx`select
      (select count(*) from packages where photographer_id = ${p.id}) + (select count(*) from package_images where package_id = ${pk.id})
      + (select count(*) from portfolio_segments where photographer_id = ${p.id}) + (select count(*) from portfolio_images where segment_id = ${seg.id})
      + (select count(*) from photographer_services where photographer_id = ${p.id}) + (select count(*) from service_reviews where photographer_id = ${p.id}) as n,
      current_setting('app.cascade_delete', true) as flag`;
    check("photographer deletion: admin delete removes the profile and its content", gone.count === 1 && Number(left.n) === 0, `left ${left.n}`);
    check("photographer deletion: cascade flag is cleared afterwards", !left.flag);
    throw new Rollback();
  });
} catch (e) {
  if (!(e instanceof Rollback)) { console.error(e); failed++; }
}
await sql.end();
console.log(failed ? `${failed} FAILED` : "all database invariant checks passed");
process.exit(failed ? 1 : 0);
