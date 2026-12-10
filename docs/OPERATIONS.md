# PP.In operations runbook

Items marked **To decide** or **To verify** are not configured. Nothing in this file proves that production is set up.

## 1. Environments

Use separate staging and production environments: separate Supabase projects, R2 buckets, OAuth clients and secrets. Never point staging at production data.

## 2. Configuration

Secrets live in the hosting platform's secret store and in GitHub environment secrets, never in Git or in an image. Never print `.env*` files. List names only: `grep -oE '^[A-Z0-9_]+=' .env.local`.

| Variable | Secret | Needed at | Notes |
|---|---|---|---|
| `DATABASE_URL` | Yes | Build and run | Production: Supabase transaction pooler, port 6543 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | Build | Baked into the build |
| `NEXT_PUBLIC_SITE_URL` | No | Build | Public origin, no trailing slash |
| `NEXT_PUBLIC_CONTACT_EMAIL`, `_PHONE`, `_WHATSAPP` | No | Build | Optional |
| `R2_PUBLIC_URL` | No | Build and run | Also fixes the image optimizer and CSP |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Yes (keys) | Run | Without them uploads are disabled |
| `TRUSTED_PROXY_HOPS` | No | Run | See README, "reverse proxy requirements" |
| `GTM_ID` | No | Build | Production only. Unset = no Tag Manager |
| `NEXT_PUBLIC_SENTRY_DSN` | No | Build | Browser error reports |
| `SENTRY_DSN` | No | Run | Server error reports |
| `ALLOW_INDEXING` | No | Build | `true` only for the public production build. Not needed on Vercel: its production deployment (`VERCEL_ENV=production`) is indexed automatically, previews never are |
| `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION` | No | Build | Optional |

Do not set `SUPABASE_SERVICE_ROLE_KEY` on the app server. Only local scripts use it.

Google OAuth and SMTP (SendPulse) credentials belong to Supabase Auth: set them in the Supabase dashboard.

At start the server exits if `DATABASE_URL` or a Supabase public value is missing, or if a server secret is exposed as `NEXT_PUBLIC_`. Messages name variables only.

**Outstanding:** rotate `SENDPULSE_SMTP_PASS` (it was printed into session output twice) and update it everywhere it is configured.

## 3. Build

The build prerenders public pages, so it **needs a database with the schema applied**. Build each environment against its own database, otherwise its pages start with another environment's content.

```bash
docker build --secret id=database_url,env=DATABASE_URL \
  --build-arg NEXT_PUBLIC_SUPABASE_URL --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY \
  --build-arg NEXT_PUBLIC_SITE_URL --build-arg R2_PUBLIC_URL -t pp-app:$(git rev-parse --short HEAD) .
```

On Linux, add `--network=host` if the database is on the build machine. One image serves one environment, because public values are baked in.

## 4. Deployment

**To decide:** hosting provider, registry, region, domain, TLS and CDN.

`.github/workflows/deploy.yml` runs CI and then waits for the GitHub environment rules. Its deploy step fails on purpose until a provider is chosen. To finish it:

1. Create GitHub environments `staging` and `production`. Add required reviewers to `production` and limit it to `main`. Check that your GitHub plan offers required reviewers for this repository.
2. Add each environment's secrets and variables from section 2.
3. Replace the failing step with the provider's build and release commands.
4. Protect `main`: require a pull request and the CI jobs `verify`, `secrets` and `image`.
5. Turn off any automatic deploy-on-push at the provider. It would bypass the gate.

Release order:

1. Check that a restorable backup exists (section 6).
2. Apply database migrations (section 5).
3. Deploy the image to staging, then check `/api/health`, login, one upload and one public page.
4. Approve and deploy production. Repeat the checks.

Rollback: redeploy the previous image tag. Migrations are not reversed by this.

## 5. Database migrations

Pending for production: `0040`, `0041`, `0042`. Follow `PP_IN_PHASE_4_FINAL_CLOSEOUT.md` section 5. `0040` must be applied before or with the application release. Never edit an applied migration: roll back with a new one.

## 6. Backup and recovery

**Status: not ready. No production backup has been verified and no production restore has been tested.**

**To decide:** acceptable data loss (RPO) and downtime (RTO).

### Database (Supabase)

**To verify:** plan; backup frequency and retention; whether PITR is enabled and its window. Supabase documents daily backups for paid plans only; PITR is a paid add-on.

Restore drill, into a **new** project, never over production:

1. Restore a backup or point in time into a separate project, using the dashboard option your plan offers.
2. Compare row counts for `photographers`, `packages`, `service_reviews` and `auth.users`.
3. Check that policies, grants, indexes and the trigger `assign_default_role_trigger` on `auth.users` exist.
4. Set the Auth settings, which a database restore may not carry over.
5. Point a staging app at it. Check `/api/health`, one login and one public page.
6. Record the date, who ran it, how long it took and the result.

A second, provider-independent copy is advisable. `pg_dump -Fc` over the direct connection (not the pooler), stored encrypted outside Supabase, is one way. **To decide:** where it is stored and who runs it.

### Images (Cloudflare R2)

Database backups do not contain images. R2 does not implement S3 object versioning, so a deleted or overwritten object cannot be recovered from the bucket itself. The app never overwrites keys, but it does delete them.

**To decide** (both can add storage cost):

- A scheduled copy to a second bucket with a separate token, using copy (never a mirroring sync, which repeats deletions).
- An R2 bucket lock rule, which blocks deletion for a set period. The app's own deletions then fail quietly and leave orphan files until the period ends.

Restore: copy the missing keys from the second bucket back under the same names, then load a page that uses them.

### Code and configuration

Code is in Git. **To do:** keep a private record of Supabase Auth settings, DNS, R2 bucket settings and the variable names set per environment. Tag each production release.

## 7. Health, logs and incidents

| Endpoint | Meaning | Use for |
|---|---|---|
| `/api/health/live` | Process answers | Restart decisions (the image's `HEALTHCHECK`) |
| `/api/health` | App reaches the database (200 or 503) | Load balancer readiness and uptime checks |

Logs are JSON lines on stdout and stderr. Events to alert on: `request failed`, `health check failed`, `shared rate limit unavailable, using in-memory`, `upload failed`, `config`. `csp violation` shows what the Report-Only policy would block. Next.js also prints its own unformatted copy of uncaught errors, which is not scrubbed: restrict who can read logs.

**To decide:** log retention, alerting, uptime monitor and error tracking service.

First steps in an incident:

1. `/api/health/live` fails: restart or roll back the app.
2. Live passes but `/api/health` fails: check the database status, connection limits and `DATABASE_URL`.
3. Errors after a release: redeploy the previous image.
4. Data loss: stop writes, then restore into a new project (section 6) before changing anything.
5. Exposed secret: rotate it at the provider, update the environment, redeploy.

## 8. Maintenance

- Dependabot proposes weekly updates. Major versions are planned by hand.
- CI runs weekly and fails on new production dependency advisories or fixable high or critical image findings.
- Orphaned images: `node scripts/r2-orphans.mjs` (dry run by default). Not scheduled.
