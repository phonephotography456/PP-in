# Running the test suites safely

Most suites write to the database. Some commit fixtures and delete them afterwards (`test-public`, `test-seo`,
`test-cms-browser`), some pause the ranking cron job and break a function on purpose (`test-rank-app`), some write
continuously (`test-rank-queue`, `load-test`). **Never point them at the everyday development stack.** Use a second,
disposable Supabase stack.

## Which suites need what

| Kind | Suites | Needs |
|---|---|---|
| Pure (no database) | `test-variants`, `test-pagination`, `test-cache` part A, `test-security` pure part | nothing |
| One rolled-back transaction | `test-rls`, `test-pricing`, `test-database` (these three are `npm test`), `test-admin`, `test-photographer`, `test-reviews`, `test-cms` | database; an admin login (`--ensure-admin`); demo data for `test-admin` (`npm run seed:dev`) |
| Committed fixtures, removed at the end | `test-bulk-import`, `test-security` with `SECURITY_DB=1` | database; `test-bulk-import` also needs `NODE_PATH` to a folder with an empty `server-only/index.js` and `npx tsx` |
| Built app | `test-cache` part B, `test-security` HTTP part, `test-auth` | `npm run build`, a running `next start`, `APP_URL` |
| Own server | `test-public`, `test-seo` | `npm run build`; `TEST_PORT` free (they start their own `next start` with the R2 stub) |
| Headless Chrome | `test-portals-browser`, `test-forms`, `test-uploads`, `test-reviews-browser`, `test-cms-browser`, `test-cache-browser` | a running app, `PW_DIR` (playwright-core installed outside the repo), `CHROME_PATH` |
| Disposable database only | `test-rank-app`, `test-rank-queue`, `load-test` | as above, plus the pg_cron job |
| Never in a local run | `test-r2-live`, `r2-orphans` | they use a real storage bucket |

## Setting up the disposable stack

1. Export the code without any env file: `git archive main | tar -x -C <folder>`.
2. In **that copy** edit `supabase/config.toml`: a new `project_id`, every port moved to an unused range, and the services
   you do not need switched off (studio, realtime, storage, analytics, edge runtime, Google login). Keep Auth, the API
   gateway and the mail catcher.
3. Pin the Postgres image to the version PP.IN runs. The CLI default (17.6) crashes `test-database`:
   `mkdir -p supabase/.temp && printf '17.12.0.002' > supabase/.temp/postgres-version`
   Copy only that file, never `project-ref`, `linked-project.json` or `pooler-url` (they link to production).
4. `supabase start -x studio,realtime,storage-api,imgproxy,postgres-meta,edge-runtime,logflare,vector,supavisor`
5. Create `.env.local` in the copy from `supabase status`: `DATABASE_URL` (user `postgres`), the two public Supabase
   values, the service key, `NEXT_PUBLIC_SITE_URL=http://localhost:3100`, `MAIL_URL` (mail catcher). Use **invalid**
   storage values (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` = `invalid`, any `R2_BUCKET` and
   `R2_PUBLIC_URL`). Set no Sentry, Google Tag Manager or mail credentials.
6. `npm ci`, then `node --env-file=.env.local scripts/test-prep.mjs --confirm-disposable --ensure-admin`, then
   `npm run seed:dev`.

## Rules every run follows

- **Storage:** start the app with `npx next start -p 3100` and `NODE_OPTIONS="--require ./scripts/r2-stub.cjs"`, a
  `R2_STUB_DIR`, and invalid keys. Load the same stub in the test process (`test-uploads`, `test-forms`). A server started
  any other way once wrote test images to the real bucket.
- **Login limits:** all tests share one per-IP login bucket. Clear it before each suite that signs in:
  `node --env-file=.env.local scripts/test-prep.mjs --confirm-disposable --clear-rate-limits`.
- **Do not cut `test-public` short:** a half-done cleanup leaves fixture rows behind (a hidden homepage FAQ section).
- **Build caches:** `test-public` and `test-seo` snapshot and restore `.next` render caches; they refuse to start if an
  interrupted run left fixture pages there. Run `npm run build` again to clear.
- **Ports:** one suite per port. `test-seo` and `test-public` take `TEST_PORT`; keep `NEXT_PUBLIC_SITE_URL` equal to the
  port the build was made for when comparing canonical URLs.
- **Checking the target:** every script prints or checks its database. If a script shows a port other than the disposable
  stack's, stop.

## CI

`.github/workflows/ci.yml` pins the same Postgres image before `supabase start` and runs `npm test` plus the security
check. Keep the pinned version equal to the PP.IN database version.
