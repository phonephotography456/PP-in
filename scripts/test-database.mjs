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
      and ((grantee in ('anon','PUBLIC') and privilege_type <> 'SELECT' and not (table_name = 'contact_messages' and privilege_type = 'INSERT')) or (grantee = 'authenticated' and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')))`);
    none("anon cannot read private columns", await tx`
      select table_name, column_name from information_schema.column_privileges where table_schema = 'public' and grantee = 'anon'
      and column_name in ('user_id','reviewer_user_id','email','reviewed_by','onboarding_completed','submitted_at','approved_at')
      and not (table_name = 'service_reviews' and column_name = 'submitted_at')
      and table_name <> 'contact_messages'`);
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
    // ---- a restricted background role can run the rank job, and nothing else ----
    await tx`create role pp_rank_test nologin`;
    await tx`grant pp_rank_test to current_user with set true, inherit false`;
    await tx`grant execute on function public.process_package_rank() to pp_rank_test`;
    const worker = async (query) => {
      try {
        return await tx.savepoint(async (sp) => { await sp`set local role pp_rank_test`; const rows = await sp.unsafe(query); await sp`reset role`; return { rows }; });
      } catch (e) { return { code: e.code }; }
    };
    const job = await worker("select public.process_package_rank() as done");
    check("rank worker role: EXECUTE alone runs the SECURITY DEFINER job", typeof job.rows?.[0]?.done === "number", JSON.stringify(job));
    for (const [what, query] of [["photographers", "select id from public.photographers"], ["contact leads", "select id from public.contact_leads"], ["the queue", "delete from app_private.rank_queue"],
      ["auth.users", "select id from auth.users"], ["the interval state", "update app_private.rank_state set last_run_at = 'epoch'"], ["the inline recompute", "select public.refresh_package_rank()"]]) {
      const r = await worker(query);
      check(`rank worker role: no access to ${what}`, r.code === "42501", JSON.stringify(r));
    }

    // ---- rank queue (0058): writes enqueue, one run recomputes for all, replies enqueue nothing ----
    const queued = async () => (await tx`select count(*)::int n from app_private.rank_queue`)[0].n;
    const [{ active }] = await tx`select app_private.rank_worker_active() as active`;
    if (!active) console.log("SKIP  rank queue checks: no active pg_cron job in this database (writes recompute inline)");
    else {
      // 0059: at most one run per 30 s. "due()" makes the next run allowed, as the passing of time would.
      const due = () => tx`update app_private.rank_state set last_run_at = 'epoch'`;
      const run = async () => (await tx`select public.process_package_rank() as wait`)[0].wait;
      const lastRun = async () => (await tx`select last_run_at::text t from app_private.rank_state`)[0].t;
      await due(); await run();
      const [q] = await tx`insert into photographers (user_id, business_name, slug, status) values (gen_random_uuid(), 'Q', 'db-rank-zz', 'approved') returning id`;
      await tx`insert into photographer_services (photographer_id, service_id) values (${q.id}, ${svc.id})`;
      const [k] = await tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price) values (${q.id}, ${svc.id}, 'basic', 'n', 5000, 5000, 5000) returning id`;
      const ranked = async () => (await tx`select 1 from package_rank where package_id = ${k.id}`).length === 1;
      check("rank queue: a new package is queued, not ranked inside the write", (await queued()) > 0 && !(await ranked()));
      await tx`update packages set offer_price = 4000 where id = ${k.id}`;
      await due();
      check("rank queue: one run covers every queued write and empties the queue", (await run()) === 0 && (await ranked()) && (await queued()) === 0);
      check("rank queue: nothing queued = nothing to do", (await run()) === 0);
      const [rv] = await tx`insert into service_reviews (photographer_id, service_id, package_id, reviewer_user_id, rating, status) values (${q.id}, ${svc.id}, ${k.id}, gen_random_uuid(), 5, 'approved') returning id`;
      check("rank queue: a new review is queued", (await queued()) === 1);
      const before = await lastRun();
      const wait = await run();
      check("interval: a second run inside 30 s is refused, says how long to wait, and keeps the queue", wait > 0 && wait <= 30 && (await queued()) === 1 && (await lastRun()) === before, String(wait));
      // A failed run changes neither the queue nor the interval, so it is retried at once.
      await due();
      const epoch = await lastRun();
      const failure = await tx.savepoint(async (sp) => {
        await sp.unsafe("create or replace function public.refresh_package_rank() returns void language plpgsql as $f$ begin raise exception 'injected'; end $f$");
        await sp`select public.process_package_rank()`;
      }).then(() => "", (e) => e.message);
      check("failed run: error raised, queue kept, interval not used up", /injected/.test(failure) && (await queued()) === 1 && (await lastRun()) === epoch, failure);
      check("failed run: the retry succeeds at once", (await run()) === 0 && (await queued()) === 0);
      await tx`update service_reviews set reply_text = 'thanks', replied_at = now() where id = ${rv.id}`;
      check("rank queue: a photographer reply is not queued", (await queued()) === 0);
      await tx`update service_reviews set rating = 1 where id = ${rv.id}`;
      check("rank queue: a rating change is queued", (await queued()) === 1);
      // Admin rule changes do not wait for the interval: they recompute inside the write.
      const [w] = await tx`insert into packages (photographer_id, service_id, level, name, price, base_price, offer_price) values (${q.id}, ${svc.id}, 'standard', 's', 6000, 6000, 6000) returning id`;
      await tx`update ranking_rules set priority = priority`;
      check("interval: an admin ranking-rule change recomputes immediately", (await tx`select 1 from package_rank where package_id = ${w.id}`).length === 1);
      await due(); await run();
      // the queued result must equal what an inline recompute gives
      const order = async () => (await tx`select string_agg(package_id::text, ',' order by position) as o from package_rank`)[0].o;
      const viaQueue = await order();
      await tx`select public.refresh_package_rank()`;
      check("rank queue: same order as a direct recompute", viaQueue === (await order()));
      // The database job waits out the rest of the interval itself.
      await tx`update app_private.rank_state set last_run_at = clock_timestamp() - interval '28 seconds'`;
      await tx`update packages set offer_price = 3900 where id = ${k.id}`;
      const t0 = Date.now();
      await tx`select public.process_package_rank_cron()`;
      check("cron path: waits for the interval, then runs", (await queued()) === 0 && Date.now() - t0 >= 1500, String(Date.now() - t0));
    }
    throw new Rollback();
  });
} catch (e) {
  if (!(e instanceof Rollback)) { console.error(e); failed++; }
}
await sql.end();
console.log(failed ? `${failed} FAILED` : "all database invariant checks passed");
process.exit(failed ? 1 : 0);
