// Prepares a DISPOSABLE local test database for the suites (see docs/TESTING.md).
// Refuses anything but a loopback database and needs --confirm-disposable, so it cannot run by accident against a remote
// database. Point DATABASE_URL at the isolated test stack, never at the everyday development stack.
//   node --env-file=.env.local scripts/test-prep.mjs --confirm-disposable [--clear-rate-limits] [--ensure-admin]
//
//   --clear-rate-limits  empties app_private.rate_limits. Every test shares one per-IP login bucket
//                        (TRUSTED_PROXY_HOPS=0), so run it before each browser or auth suite.
//   --ensure-admin       adds the admin login CI uses (ci-admin@test.invalid) when it is missing; test-pricing and
//                        test-admin expect an admin to exist.
import postgres from "postgres";

const args = new Set(process.argv.slice(2));
const raw = process.env.DATABASE_URL;
if (!raw) throw new Error("DATABASE_URL is not set.");
const url = new URL(raw);
if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) throw new Error(`Refusing to run against ${url.hostname}: only a loopback database is allowed.`);
if (!args.has("--confirm-disposable")) throw new Error(`Target is ${url.hostname}:${url.port}${url.pathname}. Re-run with --confirm-disposable if this is the disposable test database.`);

const sql = postgres(raw, { max: 1, prepare: false });
try {
  console.log(`target ${url.hostname}:${url.port}${url.pathname}`);
  if (args.has("--clear-rate-limits")) {
    const r = await sql`delete from app_private.rate_limits returning key`;
    console.log(`rate limits cleared: ${r.length} rows`);
  }
  if (args.has("--ensure-admin")) {
    const r = await sql`
      insert into auth.users (id, email, raw_app_meta_data)
      select gen_random_uuid(), 'ci-admin@test.invalid', '{"role":"admin"}'::jsonb
      where not exists (select 1 from auth.users where email = 'ci-admin@test.invalid') returning email`;
    console.log(r.length ? "admin created: ci-admin@test.invalid" : "admin already present");
  }
  if (!args.has("--clear-rate-limits") && !args.has("--ensure-admin")) console.log("nothing to do: pass --clear-rate-limits and/or --ensure-admin");
} finally {
  await sql.end();
}
