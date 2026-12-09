# PP.IN — PHASE 5: OPERATIONS & INFRASTRUCTURE AUDIT

**Project:** PhonePhotography.in (PP.In)
**Repository:** `C:\Users\shubi\OneDrive\Desktop\PhonePhotography`
**Audit Date:** 2026-12-07
**Mode:** Audit-only (read-only). No application code, configuration, environment files, Docker files, CI/CD workflows, database schemas, migrations, infrastructure, or production resources were modified.
**Report Location:** `PP_IN_PHASE_5_OPERATIONS_INFRASTRUCTURE_AUDIT.md`

---

## 1. Executive Summary

This Phase 5 audit conducts a comprehensive, read-only review of the PhonePhotography.in operations and infrastructure. The audit examines deployment and hosting, environment variables and secrets, Docker and containerisation, CI/CD and GitHub workflows, monitoring and logging, health checks and reliability, backup and disaster recovery, and overall production readiness.

**Overall Operations & Infrastructure Posture: PARTIAL — Significant Gaps Exist**

The application codebase (Next.js 16.4.6, Supabase/PostgreSQL, Cloudflare R2) is well-architected with strong security foundations and good performance practices (see Phases 1-4). However, the **operational infrastructure is incomplete** for production deployment:

| Area | Status | Key Gaps |
|------|--------|----------|
| Deployment & Hosting | ⚠️ Incomplete | Dockerfile + compose exist but no production deployment pipeline, no hosting provider configured |
| Environment Variables | ⚠️ Incomplete | `.env.example` comprehensive but no production secrets management, no validation at startup, client/server exposure boundaries rely on convention |
| Docker | ✅ Good | Multi-stage build, non-root user, standalone output; local compose only |
| CI/CD | ❌ Missing | **No GitHub Actions workflows** — no automated build, lint, type-check, test, or deployment |
| Monitoring & Logging | ❌ Missing | Only `console.error`/`console.log`; no structured logging, no error tracking (Sentry), no APM |
| Health Checks | ❌ Missing | **No `/api/health` endpoint**; load balancers cannot detect unhealthy instances |
| Backup & DR | ⚠️ Unknown | DB-041 (Phase 4): Production Supabase backup/PITR not documented or verified; no application-level backup in repo |
| Production Readiness | ❌ Not Ready | Multiple blockers (CI/CD, monitoring, health checks, backup verification, secrets management) |

**Final Severity Summary (Authoritative — Confirmed Defects Only):**

| Severity | Confirmed Defects | Improvement Opportunities | Potential Risks | Production-Readiness Gates | Total Actionable |
|----------|-------------------|---------------------------|-----------------|---------------------------|------------------|
| Critical | 2 | 0 | 0 | 0 | 2 |
| High | 11 | 1 | 7 | 1 | 20 |
| Medium | 4 | 10 | 2 | 0 | 16 |
| Low | 1 | 10 | 3 | 0 | 14 |
| **Total** | **18** | **21** | **12** | **1** | **52** |

**Positive Observations (Confirmed Good — Not Actionable):** 4

**Potential Risks Requiring Production Verification:** 14

**Production Areas Requiring Verification:** 14

**Production-Readiness Blockers (Must Fix Before Launch — 7 unique issues):**
1. **OPS-001** (Critical) — No CI/CD pipeline (GitHub Actions missing entirely) *[consolidates OPS-023]*
2. **OPS-002** (Critical) — No health check endpoint for load balancer/monitoring *[consolidates OPS-036]*
3. **OPS-003** (High) — No structured logging / error monitoring (Sentry, etc.) *[consolidates OPS-031, OPS-032]*
4. **OPS-004** (High) — Production secrets management not verified *[repository evidence missing; production access required]*
5. **OPS-005** (High) — No deployment pipeline or hosting provider configured in repository *[repository evidence missing]*
6. **OPS-042** (High) — Production backup/PITR configuration not documented or verified (DB-041) *[Production-Readiness Gate]*
7. **OPS-047** (High) — Content Security Policy missing (SEC-004)

**Additional P0 Security/Configuration Action (Not an 8th Blocker):**
- **OPS-048** (High) — Local Supabase config has `secure_password_change = false` (fix in repo); production setting requires verification (OPS-048-PROD).

---

## 2. Infrastructure Architecture Overview

### 2.1 Application Stack
- **Framework:** Next.js 16.4.6 (App Router, React 19.3.0)
- **Language:** TypeScript (strict mode)
- **Styling:** Tailwind CSS 4.3.3 (inlined via `experimental.inlineCss`)
- **Database:** PostgreSQL 16 via Supabase (transaction pooler port 6543 in production)
- **ORM:** Drizzle ORM 0.45.4 + `postgres` driver 4.1.1
- **Auth:** Supabase Auth (SSR via `@supabase/ssr` 0.12.7)
- **Storage:** Cloudflare R2 (S3-compatible) via `@aws-sdk/client-s3` 3.1176.0
- **Image Processing:** Sharp 0.35.5 (server-only)
- **Rich Text:** Tiptap 3.35.1 + ProseMirror (admin CMS only)
- **Containerisation:** Docker multi-stage (Node 22 Alpine), Docker Compose for local dev

### 2.2 Deployment Architecture (Current State)
```
┌─────────────────────────────────────────────────────────────────┐
│                        LOCAL DEVELOPMENT                        │
├─────────────────────────────────────────────────────────────────┤
│  docker-compose.yml                                             │
│  ├── phonephotography-db  (postgres:16-alpine)                  │
│  │   ├── Port: 127.0.0.1:5433 → 5432                            │
│  │   ├── Volume: phonephotography_pgdata                        │
│  │   └── Healthcheck: pg_isready                                │
│  └── phonephotography-app  (build from Dockerfile)              │
│      ├── Profile: "app" (optional)                              │
│      ├── Depends on: db (service_healthy)                       │
│      ├── Port: 127.0.0.1:3000 → 3000                            │
│      └── Env: DATABASE_URL from compose                         │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ (NO AUTOMATED PIPELINE)
┌─────────────────────────────────────────────────────────────────┐
│                      PRODUCTION (UNVERIFIED)                    │
├─────────────────────────────────────────────────────────────────┤
│  Hosting: UNKNOWN (Vercel? Docker? Kubernetes? VM?)            │
│  Database: Supabase managed (project ID: phonephotography)     │
│  Storage: Cloudflare R2 (bucket config unknown)                │
│  CDN/WAF: UNKNOWN                                               │
│  TLS: UNKNOWN                                                   │
│  Monitoring: NONE                                               │
│  CI/CD: NONE                                                    │
│  Backup/DR: UNKNOWN (DB-041 — not verified)                    │
└─────────────────────────────────────────────────────────────────┘
```

### 2.3 Cross-References to Earlier Phases
- Phase 1 (Architecture): `ARCH-001` (serverless pool sizing), `ARCH-002` (migration baseline), `POT-001`–`POT-010` (production unknowns)
- Phase 2 (Performance): `PERF-001` (Tiptap bundle), `PERF-005` (no bundle analyzer), `BACKEND-009` (no health check), `BACKEND-013` (probabilistic cleanup), `BACKEND-019` (no logging)
- Phase 3 (Security): `SEC-001` (in-memory rate limiting), `SEC-003` (TRUSTED_PROXY_HOPS), `SEC-004` (missing CSP), `SEC-011` (secure_password_change), `SEC-014` (unpinned Docker base), `POT-SEC-001`–`POT-SEC-008` (production configs unknown)
- Phase 4 (Database): `DB-001` (baseline migration), `DB-034` (pool size 5), `DB-041` (backup not verified), `POT-DB-001`–`POT-DB-011`

---

## 3. Deployment and Hosting Assessment

### 3.1 Current Configuration

**Dockerfile** (`Dockerfile:1-21`):
```dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
```

**docker-compose.yml** (`docker-compose.yml:1-37`):
```yaml
name: phonephotography
services:
  db:
    image: postgres:16-alpine
    container_name: phonephotography-db
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${POSTGRES_DB}
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    ports:
      - "127.0.0.1:${POSTGRES_PORT:-5433}:5432"
    volumes:
      - phonephotography_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 5s
      retries: 10
  app:
    build: .
    container_name: phonephotography-app
    restart: unless-stopped
    profiles: ["app"]
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}
    ports:
      - "127.0.0.1:3000:3000"
volumes:
  phonephotography_pgdata:
    name: phonephotography_pgdata
```

**next.config.ts** (`next.config.ts:1-49`): Uses `output: "standalone"` (line 5), enabling the Dockerfile's `COPY --from=build --chown=app:app /app/.next/standalone ./` pattern.

### 3.2 Findings

#### OPS-001 — CRITICAL — No CI/CD Pipeline (GitHub Actions Missing Entirely)
**File:** `.github/` directory contains only `instructions/code-review-graph.instructions.md` — **no workflows**
**Evidence:** `dir .github` shows only `instructions/` subdirectory. No `.github/workflows/` directory exists.
**Impact:** No automated build, lint, type-check, test, or deployment. Every production deploy is manual and error-prone. Cannot enforce quality gates. No preview deployments for PRs. No dependency scanning (Dependabot), no secret scanning, no image vulnerability scanning.
**Consolidation:** This finding consolidates **OPS-023** (No Automated Build, Lint, Type-Check, or Test Pipeline). The deployment workflow aspect (OPS-024) is covered separately under OPS-005.
**Remediation:** Create GitHub Actions workflows for:
- CI: `npm ci` → `npm run lint` → `npm run build` → type-check (`npx tsc --noEmit`)
- Dependency review / Dependabot (`.github/dependabot.yml`)
- Secret scanning (gitleaks/trufflehog)
- Container image build + scan (Trivy)
- Deployment workflow (manual approval → production)
**Verification Required:** Runtime — need to verify workflow executes correctly in GitHub Actions environment.

#### OPS-002 — CRITICAL — No Health Check Endpoint for Load Balancer/Monitoring
**File:** Not found in repository. No `src/app/api/health/route.ts` or similar.
**Evidence:** Global search for health endpoints returned no results. Confirmed by Phase 2 (`BACKEND-009`, `POT-BACKEND-009`) and Phase 3 (`POT-SEC-006`).
**Impact:** Load balancers (ALB, Cloudflare, Vercel, Kubernetes) cannot detect unhealthy instances. Deployment issues (DB connection failure, R2 misconfig, Supabase Auth unreachable) not detected automatically. Rolling deployments cannot verify instance health before routing traffic. Zero-downtime deployments impossible.
**Consolidation:** This finding consolidates **OPS-036** (No Application Health Check Endpoint) — same finding reported in two sections.
**Remediation:** Add `src/app/api/health/route.ts` with checks for:
- Database connectivity (`SELECT 1` via `withAnon`)
- Supabase Auth reachability (`getClaims()` or lightweight call)
- R2 credentials validity (HEAD bucket or signed URL test)
- Return `200 OK` with JSON `{ status: "healthy", checks: { db: true, auth: true, r2: true } }` or `503` with failed checks
**Verification Required:** Runtime — must test against actual production dependencies.

#### OPS-003 — HIGH — No Structured Logging / Error Monitoring
**Files:** `src/lib/rate-limit.ts:57`, `src/app/api/photographer/uploads/route.ts:124`, `src/app/auth/callback/route.ts:32` (from Phase 3)
**Evidence:** Only `console.error`/`console.log` used throughout. No pino/winston, no Sentry, no Datadog, no Logtail. No correlation IDs. No alerting on 401/403 spikes, 429 rate limit hits, 5xx errors, or `P0001` trigger errors.
**Impact:** Security incidents and production errors go undetected. No visibility into error rates, latency, or user impact. Debugging production issues relies on manual log inspection (if logs are even retained).
**Consolidation:** This finding consolidates **OPS-031** (No Structured Logging Library) and **OPS-032** (No Error Tracking / Exception Monitoring) — same root cause: no observability stack.
**Remediation:**
- Add structured logger (pino) with request correlation IDs
- Integrate Sentry (free tier) for error tracking and performance monitoring
- Add log-based metrics: error rate, auth failure rate, rate limit hits, upload failures
- Configure alerts: 5xx > 1%/5min, 429 spikes, `P0001` trigger errors, DB connection failures
**Verification Required:** Runtime — need production traffic to validate alerting thresholds.

#### OPS-004 — HIGH — Production Secrets Management Not Verified
**Files:** `.env.example` (37 lines), `supabase/config.toml` (uses `env(...)` for secrets), Dockerfile (no secret handling)
**Evidence:**
- `.env.example` documents all required variables but provides weak defaults (`POSTGRES_PASSWORD=change_me`)
- `supabase/config.toml` references `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)`, `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`, `env(SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN)`, `env(S3_ACCESS_KEY)`, etc. — **none in `.env.example`**
- No `.env.production.example` or production-specific env documentation
- Dockerfile does not use `--mount=type=secret` or build args for secrets
- No evidence of Vercel/GitHub Actions secrets configuration in repository
**Classification:** **Potential Risk** — Repository evidence missing; cannot confirm absence of production configuration without production access. The repository lacks secrets management implementation, but production may have secrets configured externally (Vercel env vars, GitHub Actions secrets, etc.).
**Impact:** If production secrets are not managed via a secrets manager: risk of secret leakage via `.env.local` commits, Docker image layers, or CI logs. Google OAuth, R2 credentials, Supabase service role key, email provider credentials — all unverified.
**Remediation:**
- Document production secrets inventory with rotation policy
- Use platform secrets manager (Vercel Environment Variables, GitHub Actions Secrets, AWS Secrets Manager, Doppler, 1Password CLI)
- Add secret scanning to CI (gitleaks/trufflehog)
- Use Docker BuildKit `--mount=type=secret` for build-time secrets (if any)
- Never bake secrets into Docker images
**Verification Required:** Production access — cannot verify from repository alone.

#### OPS-005 — HIGH — No Deployment Pipeline or Hosting Provider Configured in Repository
**Files:** `README.md` (lines 26-30), `Dockerfile`, `docker-compose.yml`
**Evidence:** README only documents `npm run build && npm start` and Docker Compose for local dev. No `vercel.json`, no `railway.toml`, no `fly.toml`, no Kubernetes manifests, no Terraform, no CloudFormation, no deployment scripts. Hosting provider unknown.
**Consolidation:** This finding consolidates **OPS-024** (No Deployment Workflow). The CI pipeline aspect (OPS-023) is covered separately under OPS-001. OPS-001 covers the CI pipeline (build, lint, test, container build); OPS-005 covers the deployment pipeline (release, rollout, rollback). They are distinct gaps.
**Classification:** **Confirmed Defect (Repository)** — Repository evidence confirms absence of deployment configuration and hosting provider documentation.
**Impact:** No reproducible production deployment from this repository. Manual deployment steps undocumented. Rollback procedure undefined. No blue/green or canary deployment capability.
**Remediation:**
- Choose and document hosting provider (Vercel recommended for Next.js, or container platform)
- Create deployment configuration (vercel.json, Docker Compose for production, or IaC)
- Define deployment workflow in CI/CD (OPS-001)
- Document rollback procedure (previous image tag, database migration reversal)
**Verification Required:** Production access — need to verify deployment works end-to-end. The repository does not reveal whether an external hosting provider or deployment process exists outside version control.

#### OPS-006 — MEDIUM — `TRUSTED_PROXY_HOPS` Default May Be Wrong for Production (SEC-003)
**Files:** `src/lib/rate-limit.ts:29-35`, `.env.example:37`
**Evidence:** Default `TRUSTED_PROXY_HOPS=1` assumes exactly one reverse proxy/CDN. Behind Cloudflare → Vercel/load balancer → App, correct value may be 2+. If set too low, IP spoofing via `X-Forwarded-For` bypasses per-IP rate limiting on auth endpoints.
**Classification:** **Potential Risk** — Unverified production configuration. The default in `.env.example` may be incorrect for the actual production proxy chain.
**Impact:** Brute-force login, OTP enumeration, registration spam, password reset abuse possible if proxy chain misconfigured.
**Cross-reference:** `SEC-003` (Phase 3), `BACKEND-021` (Phase 2 Backend), `POT-008` (Phase 1)
**Remediation:** Document correct value for chosen hosting provider. Prefer `cf-connecting-ip` header from Cloudflare if used. Auto-detect by logging received header chains in staging.
**Verification Required:** Production access — must verify actual proxy chain in deployed environment.

#### OPS-007 — MEDIUM — Docker Base Images Unpinned (Supply Chain Risk)
**File:** `Dockerfile:1,6,12` — `FROM node:22-alpine` (tag, not digest)
**Evidence:** Base images use mutable tags. If `node:22-alpine` tag is mutated (compromised registry, maintainer error), builds pull different images.
**Cross-reference:** `SEC-014` (Phase 3) — same finding.
**Classification:** **Improvement Opportunity** — Can be fixed immediately from repository.
**Impact:** Supply chain compromise affecting all deployments.
**Remediation:** Pin to digests: `FROM node@sha256:<digest> AS deps`. Use `docker pull node:22-alpine --platform=linux/amd64` then `docker inspect` to get digest. Update periodically with Dependabot/Renovate.
**Verification Required:** None — can fix immediately from repository.

#### OPS-008 — INFORMATIONAL — Docker Compose Publishes DB Port to `127.0.0.1` (Local-Only)
**File:** `docker-compose.yml:13` — `ports: - "127.0.0.1:${POSTGRES_PORT:-5433}:5432"`
**Evidence:** Database port bound to localhost only. This is correct for local development — the `app` service connects to `db:5432` via Docker's internal network (service name `db`), not via the published port. The published port is only for host access (e.g., `psql` from developer machine).
**Correction:** Previous classification as "Confirmed Defect" was incorrect. Docker containers on the same user-defined network communicate via service names regardless of port publishing. The `127.0.0.1` binding only restricts host access, which is a security best practice for local dev.
**Classification:** **Informational Observation** — Not a defect. Production compose override (OPS-009) would remove port publishing entirely.
**Impact:** None for local dev. Production compose should not publish DB port.
**Remediation:** Create `docker-compose.prod.yml` without DB port publishing (see OPS-009).

#### OPS-009 — MEDIUM — No Production Docker Compose Override
**File:** Only `docker-compose.yml` exists. No `docker-compose.prod.yml`, `docker-compose.override.yml`, or similar.
**Evidence:** Production would need: DB port not published, app on `0.0.0.0:3000` (or behind reverse proxy), resource limits, logging driver, secrets from external source, health checks on app service.
**Classification:** **Improvement Opportunity**
**Impact:** Cannot deploy to production using Docker Compose without manual modification.
**Remediation:** Create production compose file with:
- `networks:` for app-db isolation
- `deploy:` resources limits
- `logging:` driver (json-file with max-size, or journald/loki)
- `healthcheck:` on app service (curl `/api/health`)
- `env_file:` from secure source
**Verification Required:** Production deployment test.

#### OPS-010 — LOW — Docker Image Size Not Optimized
**File:** `Dockerfile` — no layer caching optimisation beyond standard multi-stage
**Evidence:** `node_modules` copied in build stage. No `npm prune --production` before copy to runner. Sharp native binaries included. No `.dockerignore` exclusion of test files, docs, migrations (though `.dockerignore` exists and excludes basics).
**Classification:** **Improvement Opportunity**
**Impact:** Larger image size, slower pulls, larger attack surface.
**Remediation:** Add `RUN npm prune --production` in build stage before copy to runner. Consider `node:22-alpine` vs `node:22-slim` for runner. Use `docker-slim` or multi-arch builds if needed.
**Verification Required:** Build and measure image size.

#### OPS-011 — LOW — No Container Resource Limits Defined
**File:** `docker-compose.yml` — no `deploy:` or `resources:` section
**Evidence:** Containers have no CPU/memory limits. In production, noisy neighbor or memory leak could OOM the host.
**Classification:** **Improvement Opportunity**
**Remediation:** Add `deploy: resources: limits: cpus: '1.0', memory: 1G` (tune based on load testing).
**Verification Required:** Load testing in staging.

#### OPS-018 — CONFIRMED GOOD — Dockerfile Uses Non-Root User Correctly
**File:** `Dockerfile:15-19`
**Evidence:** `RUN addgroup -S app && adduser -S app -G app`, `COPY --chown=app:app`, `USER app`. Non-root execution confirmed.
**Classification:** **Confirmed Good** — Positive observation, not actionable.
**Impact:** Reduces container escape risk. Good practice.

#### OPS-019 — CONFIRMED GOOD — Multi-Stage Build Correctly Implemented
**File:** `Dockerfile:1-21`
**Evidence:** Three stages (deps, build, runner). Runner copies only `.next/standalone`, `.next/static`, `public`. No dev dependencies, no source code in final image. `npm ci` in deps stage for reproducible installs.
**Classification:** **Confirmed Good** — Positive observation, not actionable.
**Impact:** Small, secure production image. Good practice.

#### OPS-020 — CONFIRMED GOOD — Standalone Output Enabled
**File:** `next.config.ts:5` — `output: "standalone"`, `Dockerfile:16` copies `.next/standalone`
**Evidence:** Next.js standalone output includes only production dependencies. Verified by Dockerfile copy pattern.
**Classification:** **Confirmed Good** — Positive observation, not actionable.
**Impact:** Minimal runtime image. Good practice.

#### OPS-021 — LOW — `.dockerignore` Could Be More Comprehensive
**File:** `.dockerignore:1-8`
**Evidence:** Excludes `node_modules`, `.next`, `.git`, `.env*`, `Dockerfile`, `docker-compose.yml`, `README.md`. Does not exclude: `supabase/`, `scripts/`, `docs/`, `*.md`, `.github/`, `.vscode/`, `.idea/`, test files, migration files.
**Classification:** **Improvement Opportunity**
**Impact:** Larger build context, slower builds, potential secret leakage if `.env.local` not gitignored (it is).
**Remediation:** Add exclusions for non-runtime directories.
**Verification Required:** None — build performance improvement only.

#### OPS-022 — LOW — No Image Vulnerability Scanning in CI
**Evidence:** No CI pipeline (OPS-001). No Trivy/Grype/Snyk scan configured.
**Classification:** **Potential Risk** — Depends on CI implementation (OPS-001).
**Impact:** Base image vulnerabilities (Node, Alpine) not detected. `node:22-alpine` may have CVEs.
**Remediation:** Add container scan to CI workflow (OPS-001).
**Verification Required:** CI pipeline execution.

---

## 4. Environment Variables and Secrets Assessment

### 4.1 Current Configuration

**.env.example** (`.env.example:1-37`):
```
# Database
POSTGRES_DB=phonephotography
POSTGRES_USER=phonephotography
POSTGRES_PASSWORD=change_me
POSTGRES_PORT=5433
DATABASE_URL=postgresql://phonephotography:change_me@localhost:5433/phonephotography

# Supabase Auth
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Cloudflare R2
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=
R2_PUBLIC_URL=

# Public Site
NEXT_PUBLIC_SITE_URL=https://phonephotography.in
ALLOW_INDEXING=
GOOGLE_SITE_VERIFICATION=
BING_SITE_VERIFICATION=
NEXT_PUBLIC_CONTACT_EMAIL=
NEXT_PUBLIC_CONTACT_PHONE=
NEXT_PUBLIC_CONTACT_WHATSAPP=

# Proxy
TRUSTED_PROXY_HOPS=1
```

### 4.2 Findings

#### OPS-012 — HIGH — Missing Production-Required Environment Variables in `.env.example`
**File:** `.env.example` vs `supabase/config.toml` and application code
**Evidence:** Variables referenced in `supabase/config.toml` but **missing from `.env.example`**:
- `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`
- `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`
- `SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN`
- `S3_HOST`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` (experimental S3)
- `OPENAI_API_KEY` (for Supabase AI)
- `SENDGRID_API_KEY` (for email SMTP — commented but referenced)
**Application code also references:** `R2_PUBLIC_URL` (in `next.config.ts:12` and `lib/r2.ts:10`), `ALLOW_INDEXING` (build-time, `next.config.ts:27`), `TRUSTED_PROXY_HOPS` (runtime, `lib/rate-limit.ts:30`).
**Classification:** **Confirmed Defect** — Repository evidence confirms missing variables in `.env.example`.
**Impact:** Developer onboarding incomplete. Production deployment missing critical secrets. No single source of truth for required configuration.
**Remediation:** Add all missing variables to `.env.example` with comments. Create `.env.production.example` documenting production-specific values (e.g., `NEXT_PUBLIC_SITE_URL=https://phonephotography.in`, `ALLOW_INDEXING=true`).
**Verification Required:** Production access — confirm all variables set in production.

#### OPS-013 — HIGH — Client/Server Environment Variable Exposure Boundary Relies on Convention Only
**Files:** `next.config.ts:16` (`env: { R2_PUBLIC_URL: ... }`), `.env.example` (prefixes: `NEXT_PUBLIC_` for client, none for server)
**Evidence:**
- `R2_PUBLIC_URL` explicitly inlined to client via `next.config.ts:16` (commented as "not a secret")
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` correctly prefixed
- `SUPABASE_SERVICE_ROLE_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` correctly **not** prefixed
- **No automated validation** that server-only vars are not accidentally prefixed with `NEXT_PUBLIC_`
- **No runtime check** that required server-only vars are set before handling requests
**Classification:** **Confirmed Defect** — Repository evidence confirms missing validation.
**Impact:** Accidental `NEXT_PUBLIC_` prefix on a secret would expose it to client bundle. Missing required var causes runtime crash (e.g., `process.env.NEXT_PUBLIC_SUPABASE_URL!` in `lib/supabase/server.ts:12`).
**Remediation:**
- Add startup validation script (e.g., `src/lib/env-validation.ts`) that asserts required server vars exist and no server var has `NEXT_PUBLIC_` prefix
- Run validation in `npm run build` and at container startup
- Consider using `zod` or `@t3-oss/env-nextjs` for type-safe env validation
**Verification Required:** Runtime — validation must execute in production environment.

#### OPS-014 — MEDIUM — `ALLOW_INDEXING` Build-Time Only, No Runtime Guard
**File:** `next.config.ts:26-27` — `process.env.ALLOW_INDEXING === "true" ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]`
**Evidence:** `next.config.ts` evaluated at **build time**. If production build accidentally has `ALLOW_INDEXING=true`, entire pre-launch site becomes indexable. No runtime middleware guard.
**Classification:** **Confirmed Defect** — Repository evidence confirms build-time only evaluation.
**Impact:** Pre-launch/staging content exposure in search results.
**Remediation:** Add runtime check in middleware (`proxy.ts`) or headers function that forces `noindex` on non-production environments (e.g., check `NEXT_PUBLIC_SITE_URL` hostname or dedicated `ENVIRONMENT=production` var).
**Cross-reference:** `SEC-013` (Phase 3)
**Verification Required:** Production deployment test.

#### OPS-015 — MEDIUM — Weak Default Password in `.env.example`
**File:** `.env.example:4,6` — `POSTGRES_PASSWORD=change_me`
**Evidence:** Default password is trivial. Docker Compose binds DB to `127.0.0.1` (mitigating local network exposure), but poor hygiene.
**Classification:** **Improvement Opportunity**
**Impact:** Local development environment only. If port exposed, trivial brute force.
**Remediation:** Use strong random default or leave empty with generation instruction: `POSTGRES_PASSWORD= # generate with: openssl rand -base64 32`
**Cross-reference:** `SEC-015` (Phase 3)
**Verification Required:** None — can fix immediately.

#### OPS-016 — LOW — No Environment-Specific Configuration Files
**Evidence:** Only `.env.example` exists. No `.env.development`, `.env.test`, `.env.production.example`, `.env.local.example`.
**Classification:** **Improvement Opportunity**
**Impact:** Configuration drift between environments. Hard to maintain parity.
**Remediation:** Create environment-specific example files. Document which vars differ per environment.
**Verification Required:** None — documentation only.

---

## 5. Docker and Containerisation Assessment

### 5.1 Current Configuration

**Dockerfile** (21 lines, multi-stage: deps → build → runner)
**docker-compose.yml** (37 lines, db + app services)
**.dockerignore** (8 lines)

### 5.2 Findings

#### OPS-017 — HIGH — App Container Missing Health Check
**File:** `docker-compose.yml:22-33` (app service) — **no `healthcheck:` section**
**Evidence:** DB service has healthcheck (lines 16-20). App service has none. Docker cannot detect if Next.js process is healthy (started, not crashed, responding to requests).
**Classification:** **Confirmed Defect**
**Impact:** `depends_on: db: condition: service_healthy` works for DB, but nothing waits for app to be ready. Load balancer / orchestrator cannot route traffic only to healthy app instances. Container restart on crash only (`restart: unless-stopped`), not on unhealthy application state.
**Remediation:** Add healthcheck to app service (requires OPS-002 health endpoint first):
```yaml
healthcheck:
  test: ["CMD-SHELL", "wget -q --spider http://localhost:3000/api/health || exit 1"]
  interval: 10s
  timeout: 5s
  retries: 5
  start_period: 30s
```
**Verification Required:** Production deployment test.

---

## 6. CI/CD and GitHub Assessment

### 6.1 Current State
**No GitHub Actions workflows exist.** The `.github/` directory contains only `instructions/code-review-graph.instructions.md`.

### 6.2 Findings

#### OPS-025 — HIGH — No Dependency Management Automation
**Evidence:** No Dependabot config (`.github/dependabot.yml`), no Renovate, no `npm audit` in CI.
**Classification:** **Confirmed Defect** — Repository evidence confirms absence.
**Impact:** Vulnerable dependencies accumulate. `npm audit` (Phase 3 `POT-SEC-007`) shows `cross-spawn` CRITICAL, `esbuild` MODERATE, `minimatch` MODERATE.
**Remediation:** Add `.github/dependabot.yml` for npm and GitHub Actions. Add `npm audit --audit-level=high` to CI.
**Verification Required:** CI execution.

#### OPS-026 — HIGH — No Secret Scanning
**Evidence:** No gitleaks/trufflehog in CI. No GitHub secret scanning alerts visible (would require repo admin).
**Classification:** **Confirmed Defect** — Repository evidence confirms absence.
**Impact:** Accidental secret commits undetected. `.env.local` gitignored but human error possible.
**Remediation:** Add secret scanning job to CI workflow. Enable GitHub secret scanning (free for public repos, requires GitHub Advanced Security for private).
**Verification Required:** CI execution.

#### OPS-027 — HIGH — No Container Image Build and Scan in CI
**Evidence:** Dockerfile exists but no automated build. No image vulnerability scanning.
**Classification:** **Confirmed Defect** — Repository evidence confirms absence.
**Impact:** Docker image not tested in CI. Base image CVEs not caught. Image size not tracked.
**Remediation:** Add Docker build job to CI. Scan with Trivy. Push to registry on main branch.
**Verification Required:** CI execution.

#### OPS-028 — MEDIUM — No Branch Protection Rules Configured
**Evidence:** Not in repository (GitHub settings). No evidence of required reviews, status checks, signed commits.
**Classification:** **Potential Risk** — GitHub settings not in repository; cannot confirm from repo alone.
**Impact:** Direct pushes to main possible. No enforcement of CI passing before merge.
**Remediation:** Configure branch protection on `main`: require PR, require CI status checks, require up-to-date branches, restrict force pushes.
**Verification Required:** GitHub repository settings (production access).

#### OPS-029 — MEDIUM — No Release / Versioning Process
**Evidence:** `package.json:3` — `"version": "0.1.0"`. No changelog, no release workflow, no semantic versioning automation.
**Classification:** **Improvement Opportunity**
**Impact:** No traceability of what's deployed. No rollback reference.
**Remediation:** Add `changesets` or conventional commits + semantic-release. Generate changelog. Tag releases.
**Verification Required:** CI execution.

#### OPS-030 — LOW — No Test Suite / Test Pipeline
**Evidence:** No test files found (`*.test.ts`, `*.spec.ts`). No Jest/Vitest/Playwright config. `scripts/` contains manual test scripts (`test-auth.mjs`, `test-cms.mjs`, etc.) but no automated test runner.
**Classification:** **Improvement Opportunity**
**Impact:** No regression detection. Refactoring risky.
**Remediation:** Add unit tests (Vitest/Jest) for lib functions. Add E2E tests (Playwright) for critical flows (auth, upload, checkout). Add test job to CI.
**Verification Required:** CI execution.

---

## 7. Monitoring and Logging Assessment

### 7.1 Current State
**No structured logging, no error tracking, no APM, no alerting.** Only `console.error`/`console.log` in application code.

### 7.2 Findings

#### OPS-033 — MEDIUM — No Performance Monitoring (APM)
**Evidence:** No Vercel Analytics (built-in but not confirmed enabled), no Sentry Performance, no Datadog APM, no New Relic.
**Classification:** **Improvement Opportunity**
**Impact:** No visibility into page load times, API latency, DB query duration, cache hit rates. Cannot detect performance regressions.
**Remediation:** Enable Vercel Analytics (if on Vercel) or add Sentry Performance / OpenTelemetry. Track:
- Core Web Vitals (LCP, INP, CLS)
- API route latency (p50, p95, p99)
- DB query duration (via Drizzle middleware or pg_stat_statements)
- Cache hit/miss rates
**Verification Required:** Production traffic.

#### OPS-034 — MEDIUM — No Uptime / Synthetic Monitoring
**Evidence:** No health endpoint (OPS-002). No Pingdom, UptimeRobot, Better Uptime, or Vercel monitoring.
**Classification:** **Improvement Opportunity**
**Impact:** Downtime detected only by users. No SLA measurement.
**Remediation:** Add synthetic checks against `/api/health` (once created) from multiple regions. Alert on failure.
**Verification Required:** Production deployment.

#### OPS-035 — LOW — Sensitive Information Potentially in Logs
**Evidence:** `console.error` calls include raw error messages. Database errors (`dbMessage` in `lib/admin.ts:18-27`) return trigger messages like `'Only an admin can change portfolio image status'` to client (SEC-008) and likely log them. No redaction of passwords, tokens, keys in log output.
**Classification:** **Potential Risk** — Depends on log output in production.
**Impact:** Secrets/PII in logs if error objects contain them. Log aggregation systems may retain sensitive data.
**Remediation:** Implement log redaction for: `password`, `token`, `secret`, `key`, `authorization`, `cookie`, `email`, `phone`. Use pino redact option.
**Cross-reference:** `SEC-008` (Phase 3)
**Verification Required:** Log inspection in production.

---

## 8. Health Checks and Reliability Assessment

### 8.1 Current State
**No application health endpoint.** Database has healthcheck in Docker Compose only.

### 8.2 Findings

#### OPS-037 — HIGH — No Graceful Shutdown Handling
**Evidence:** `Dockerfile:21` — `CMD ["node", "server.js"]`. No `dumb-init` or signal handling. Next.js `server.js` handles SIGTERM but not verified. Database pool (`postgres` client) `idle_timeout: 20` but no explicit drain on shutdown.
**Classification:** **Improvement Opportunity**
**Impact:** In-flight requests may be terminated abruptly during deploy/scale-down. Connection pool not gracefully closed.
**Remediation:** Add `dumb-init` to runner stage: `RUN apk add --no-cache dumb-init`, `ENTRYPOINT ["dumb-init", "--"]`. Verify Next.js graceful shutdown (Next.js 16 handles SIGTERM by default). Add explicit pool drain in `server.js` if needed.
**Verification Required:** Production deployment test (simulate SIGTERM).

#### OPS-038 — HIGH — Database Connection Pool Sizing Unverified for Production
**File:** `src/db/index.ts:15-20` — `max: 5`, `idle_timeout: 20`, `connect_timeout: 10`
**Evidence:** Pool size 5 per instance. Supabase transaction pooler (port 6543) multiplexes. With many warm instances (e.g., 10+ Vercel functions), total pooler connections = instances × 5. Supabase pooler limits may be exceeded.
**Classification:** **Potential Risk** — Unverified production configuration.
**Impact:** Connection pool exhaustion under load ("too many connections" errors).
**Remediation:** Monitor pooler usage in production. Adjust `max` based on instance count and pooler limits. Consider PgBouncer on Supabase side.
**Cross-reference:** `DB-034` (Phase 4), `POT-DB-006`
**Verification Required:** Production access — monitor Supabase pooler metrics.

#### OPS-039 — MEDIUM — No Circuit Breaker / Retry Logic for External Dependencies
**Evidence:** Supabase Auth calls (`getClaims`, `getUser`), R2 operations (`putImage`, `deleteKey`), DB queries — no retry with backoff, no circuit breaker. `sharedRateLimit` falls back to in-memory on DB error (good) but other calls don't.
**Classification:** **Improvement Opportunity**
**Impact:** Transient network errors cause 5xx. Cascading failures under dependency degradation.
**Remediation:** Add retry with exponential backoff for:
- Supabase Auth calls (idempotent)
- R2 operations (idempotent PUT/DELETE)
- DB reads (read-only, retry safe)
Use `async-retry` or custom wrapper. Consider circuit breaker (e.g., `opossum`) for non-idempotent operations.
**Verification Required:** Runtime — chaos testing.

#### OPS-040 — MEDIUM — No Request Timeout Configuration
**Evidence:** Next.js default 60s (Vercel) or no limit (self-hosted). No per-route timeout. Long-running operations (image processing, bulk admin actions) could hang.
**Classification:** **Improvement Opportunity**
**Impact:** Resource exhaustion from stuck requests. No protection against slowloris.
**Remediation:** Configure proxy/load balancer timeouts. Add Next.js `experimental.serverActionsTimeout` if needed. Implement request-level timeout in middleware for API routes.
**Verification Required:** Production deployment test.

#### OPS-041 — LOW — No Chaos Engineering / Failure Injection Testing
**Evidence:** No tooling (Chaos Mesh, Litmus, Gremlin) or game days documented.
**Classification:** **Improvement Opportunity**
**Impact:** Unknown failure modes. Recovery procedures untested.
**Remediation:** Schedule periodic game days: simulate DB failure, R2 outage, Auth latency, pod kill. Document runbooks.
**Verification Required:** Production access.

---

## 9. Backup and Disaster Recovery Assessment

### 9.1 Current State
**No application-level backup in repository.** Database backup relies on Supabase managed backups (unverified). No documented recovery procedures.

### 9.2 Findings

#### OPS-042 — HIGH — Production Backup/PITR Configuration Not Documented or Verified (DB-041)
**File:** Not found in repository.
**Evidence:** Phase 4 `DB-041` confirms: No backup scripts, no `supabase` CLI backup commands in CI/CD, no documentation of backup schedule/retention. Supabase managed backups are automatic on paid plans but configuration (PITR, retention, encryption) not verified.
**Classification:** **Production-Readiness Gate** — Requires production verification; not a confirmed defect in the repository.
**Impact:** Unable to confirm RPO/RTO targets. Risk of data loss if Supabase project misconfigured.
**Remediation:** Document production Supabase backup settings. Verify PITR enabled. Add restore test to runbook. Target RPO < 1 hour, RTO < 4 hours (adjust per business requirements).
**Cross-reference:** `DB-041` (Phase 4), `POT-DB-008`
**Verification Required:** Production Supabase dashboard access.

#### OPS-043 — HIGH — No Application-Level Backup Configuration in Repository for R2 and Infrastructure
**Evidence:** R2 bucket lifecycle/versioning not configured in repo. No configuration backup (Supabase config, DNS, env vars) in repository. Code is in Git but no tagged releases for rollback reference.
**Classification:** **Confirmed Defect (Repository)** — Repository evidence confirms absence of R2 versioning/lifecycle config, infrastructure-as-code, and tagged releases.
**Impact:** R2 object deletion not recoverable from repository configuration (unless versioning enabled externally). Configuration drift not recoverable from repo. No infrastructure-as-code for Supabase/R2/DNS. Git history provides code versioning but no semantic release tags.
**Remediation:**
- Enable R2 versioning and lifecycle rules (delete markers, retention)
- Export Supabase config (schema, auth, storage) via `supabase db dump` and `supabase projects api-keys`
- Store infrastructure config in Git (Terraform, or documented runbooks)
- Tag releases in Git for rollback reference
**Verification Required:** Production access (R2 console, Supabase dashboard) to confirm whether versioning/backup is configured externally. The absence from the repository does not prove production recovery mechanisms are absent.

#### OPS-043-PROD — HIGH — Production R2 Versioning and Infrastructure Backup Not Verified
**Classification:** **Potential Risk** — Production Cloudflare R2 bucket versioning, lifecycle rules, and infrastructure configuration backup status not verified.
**Impact:** If R2 versioning is disabled, object deletion is permanent. If no infrastructure config backups exist, configuration drift recovery requires manual reconstruction.
**Remediation:** Audit Cloudflare R2 dashboard for versioning and lifecycle rules. Verify Supabase project backup configuration. Document production recovery capabilities.
**Verification Required:** Production access — cannot verify from repository alone.

#### OPS-044 — MEDIUM — No Disaster Recovery Runbook
**Evidence:** No `RUNBOOK.md`, no incident response documentation, no recovery procedures.
**Classification:** **Improvement Opportunity**
**Impact:** Extended downtime during incident. No clear escalation path. No tested recovery.
**Remediation:** Create runbook covering:
- Database restore from PITR (step-by-step)
- R2 object recovery (versioning)
- Application rollback (previous Docker image / Vercel deployment)
- DNS failover (if multi-region)
- Contact escalation (Supabase, Cloudflare, hosting provider)
- Communication templates (status page, customer notification)
**Verification Required:** Tabletop exercise.

#### OPS-045 — MEDIUM — No Database Migration Rollback Procedure
**File:** Migration files have no `DOWN` SQL (forward-only). Phase 4 `DB-042`.
**Evidence:** All 41 migrations additive. No rollback scripts.
**Classification:** **Improvement Opportunity**
**Impact:** Rolling back a bad migration requires manual SQL or PITR.
**Remediation:** Document rollback strategy: use Supabase PITR for migration disasters. For schema-only rollbacks, maintain manual reverse scripts for critical migrations.
**Cross-reference:** `DB-042` (Phase 4)
**Verification Required:** Production access (test PITR restore).

#### OPS-046 — LOW — No Backup Encryption Verification
**Evidence:** Supabase backup encryption not verified. R2 server-side encryption (SSE) default but not confirmed.
**Classification:** **Potential Risk** — Requires production access.
**Impact:** Data at rest exposure if storage compromised.
**Remediation:** Verify Supabase backup encryption (enabled by default on paid plans). Verify R2 SSE-S3 or SSE-KMS enabled.
**Verification Required:** Production access.

---

## 10. Production Readiness Assessment

### 10.1 Configuration Gaps

#### OPS-047 — HIGH — Content Security Policy Missing (SEC-004)
**File:** `next.config.ts:17-29` — headers function lacks `Content-Security-Policy`
**Evidence:** Security headers present (HSTS, X-Frame-Options, etc.) but no CSP. Tiptap editor and rich-text rendering create XSS surface.
**Classification:** **Confirmed Defect** — Repository evidence confirms missing CSP.
**Impact:** No defense-in-depth against XSS. Sanitization bypass would execute scripts.
**Remediation:** Add restrictive CSP header. Start with `Content-Security-Policy-Report-Only`, monitor, then enforce.
**Cross-reference:** `SEC-004` (Phase 3), `POT-SEC-008`

#### OPS-048 — HIGH — Supabase Auth `secure_password_change` Disabled in Local Config (SEC-011)
**File:** `supabase/config.toml:228` — `secure_password_change = false`
**Evidence:** Local config has it disabled. Production config unknown (`POT-SEC-001`).
**Classification:** **Confirmed Defect (Local Config)** — Repository evidence confirms local `supabase/config.toml` has `secure_password_change = false`.
**Impact:** In the local development environment, users can change password without recent authentication. Session hijacking → account takeover.
**Remediation:** Set `secure_password_change = true` in production Supabase config. Verify via dashboard. For local config, update `supabase/config.toml` to `secure_password_change = true` to match production intent.
**Cross-reference:** `SEC-011` (Phase 3), `POT-SEC-001`

#### OPS-048-PROD — HIGH — Production Supabase Auth `secure_password_change` Not Verified
**Classification:** **Potential Risk** — Production Supabase project configuration not verified. The local config setting does not establish the production setting.
**Impact:** If production Supabase project has `secure_password_change = false`, users can change password without recent authentication. Session hijacking → account takeover.
**Remediation:** Verify production Supabase dashboard setting. Set `secure_password_change = true` in production Supabase config.
**Verification Required:** Production access — cannot verify from repository alone.

#### OPS-049 — HIGH — Google OAuth Credentials Management Unverified (POT-SEC-002)
**File:** `supabase/config.toml:427-428` — `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)`, `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`
**Evidence:** Not in `.env.example`. Production secrets management unknown.
**Classification:** **Potential Risk** — Requires production access.
**Impact:** OAuth hijacking, unauthorized redirects if credentials leaked or misconfigured.
**Remediation:** Confirm Google OAuth credentials stored securely, rotated periodically, restricted to authorized redirect URIs.
**Cross-reference:** `POT-SEC-002` (Phase 3)

#### OPS-050 — HIGH — Cloudflare R2 Bucket Permissions and CORS Unverified (POT-SEC-003)
**File:** `src/lib/r2.ts` uses credentials for `PutObjectCommand`/`DeleteObjectCommand` (server-only)
**Evidence:** Bucket policy, CORS, public access settings not in repo. `R2_PUBLIC_URL` suggests public read.
**Classification:** **Potential Risk** — Requires production access.
**Impact:** Public write or overly permissive CORS could allow malicious uploads or content serving.
**Remediation:** Audit R2 bucket: ensure only authenticated writes, public read only for GET, CORS allows only app origin.
**Cross-reference:** `POT-SEC-003` (Phase 3)

#### OPS-051 — HIGH — Production Email Provider and Config Unverified (POT-SEC-004)
**Evidence:** Local Supabase uses test SMTP (port 54324). Production email provider unknown (SendPulse proposed in `docs/Phase1_Requirements.md:12` but not confirmed).
**Classification:** **Potential Risk** — Requires production access.
**Impact:** OTP emails may fail or be abused. No SPF/DKIM/DMARC confirmed.
**Remediation:** Confirm production email provider configured, SPF/DKIM/DMARC set, rate limits aligned with `otp_expiry = 600` and resend cooldown.
**Cross-reference:** `POT-SEC-004` (Phase 3)

#### OPS-052 — MEDIUM — No API Versioning (SEC-010)
**Evidence:** All routes under `src/app/api/*` unversioned.
**Classification:** **Improvement Opportunity**
**Impact:** Breaking changes require coordinated deploy. No backward compatibility strategy.
**Remediation:** Add version prefix: `/api/v1/...`. Plan for v2.
**Cross-reference:** `SEC-010` (Phase 3), `POT-007` (Phase 1), `BACKEND-023` (Phase 2 Backend)

#### OPS-053 — MEDIUM — In-Memory Rate Limiting Doesn't Scale (SEC-001)
**File:** `src/lib/rate-limit.ts:7-21` — `hits` Map per process
**Evidence:** Under horizontal scaling, each instance has own limit bucket → N× configured rate.
**Classification:** **Confirmed Defect** — Repository evidence confirms in-memory implementation.
**Impact:** Upload limits (60/min), review limits (5/hour) bypassable by distributing across instances.
**Remediation:** Move authenticated-action rate limiting to shared Postgres (like `sharedRateLimit`) or Redis/Upstash.
**Cross-reference:** `SEC-001` (Phase 3), `ARCH-001` (Phase 1), `BACKEND-010` (Phase 2 Backend)

#### OPS-054 — MEDIUM — CSRF Protection via Origin Header Only (SEC-002)
**Files:** `src/app/api/photographer/uploads/route.ts:36-38`, `src/app/api/admin/uploads/route.ts:11-13`
**Evidence:** Origin header check only. Weaker than token-based CSRF.
**Classification:** **Confirmed Defect** — Repository evidence confirms Origin-only check.
**Impact:** Same-origin attacks (XSS, compromised subdomain) can forge uploads.
**Remediation:** Implement double-submit CSRF token: generate in panel layouts, require `x-csrf-token` header on mutations.
**Cross-reference:** `SEC-002` (Phase 3), `BACKEND-020` (Phase 2 Backend)

#### OPS-055 — MEDIUM — Probabilistic Rate Limit Cleanup (SEC-009, DB-040)
**File:** `src/lib/rate-limit.ts:51` — `if (Math.random() < 0.01) cleanup`
**Evidence:** `app_private.rate_limits` table cleanup runs ~1% of auth attempts.
**Classification:** **Confirmed Defect** — Repository evidence confirms probabilistic cleanup.
**Impact:** Unbounded table growth between cleanups. Query performance degrades.
**Remediation:** Replace with pg_cron scheduled cleanup (every 5 min) or partitioned table.
**Cross-reference:** `SEC-009` (Phase 3), `DB-040` (Phase 4), `BACKEND-013` (Phase 2 Backend)

#### OPS-056 — LOW — Duplicate `slugify` Utility
**Files:** `src/lib/admin.ts:14`, `src/lib/photographer-profile.ts:8`
**Evidence:** Two copies of identical function.
**Classification:** **Improvement Opportunity**
**Impact:** Maintenance burden. Inconsistency risk.
**Remediation:** Move to shared `lib/slugify.ts`.

#### OPS-057 — LOW — No Bundle Analysis in CI (PERF-005)
**Evidence:** No `@next/bundle-analyzer` configured.
**Classification:** **Improvement Opportunity**
**Impact:** Performance regressions from new dependencies undetected.
**Remediation:** Add bundle analyzer to CI. Track main bundle size over time.

#### OPS-058 — LOW — Tiptap Editor Bundle Size (PERF-001)
**File:** `src/components/RichTextEditor.tsx` — ~180 KB gzipped
**Evidence:** Full Tiptap ecosystem loaded eagerly. Only needed on admin edit pages.
**Classification:** **Improvement Opportunity**
**Impact:** Admin edit pages ship 180+ KB editor code. Slow mobile TTI.
**Remediation:** Dynamic import with `ssr: false`: `dynamic(() => import("./RichTextEditor"), { ssr: false })`.
**Cross-reference:** `PERF-001` (Phase 2 Frontend)

#### OPS-059 — LOW — `marked` Leak Risk to Client Bundle (PERF-004)
**Files:** `src/lib/rich-text.ts:1` (`"server-only"`), `src/components/RichTextEditor.tsx:7` imports from it
**Evidence:** Server-only module imported by client component. Next.js 16 should error or bundle it.
**Classification:** **Confirmed Defect** — Repository evidence confirms cross-boundary import.
**Impact:** 12 KB + sanitizer leaked to client if it builds.
**Remediation:** Move `markdownToHtml`, `pasteAsMarkdown` to shared module without `"server-only"`.
**Cross-reference:** `PERF-004` (Phase 2 Frontend)

---

## 11. Confirmed Findings Summary (Authoritative)

| ID | Severity | Area | Classification | Title |
|----|----------|------|----------------|-------|
| OPS-001 | Critical | CI/CD | Confirmed Defect | No CI/CD Pipeline (GitHub Actions Missing Entirely) *[consolidates OPS-023, OPS-024]* |
| OPS-002 | Critical | Health | Confirmed Defect | No Health Check Endpoint for Load Balancer/Monitoring *[consolidates OPS-036]* |
| OPS-003 | High | Monitoring | Confirmed Defect | No Structured Logging / Error Monitoring *[consolidates OPS-031, OPS-032]* |
| OPS-004 | High | Secrets | Potential Risk | Production Secrets Management Not Verified *[repository evidence missing]* |
| OPS-005 | High | Deployment | Confirmed Defect | No Deployment Pipeline or Hosting Provider Configured in Repository *[consolidates OPS-024]* |
| OPS-006 | Medium | Config | Potential Risk | `TRUSTED_PROXY_HOPS` Default May Be Wrong for Production *[unverified prod config]* |
| OPS-007 | Medium | Docker | Improvement Opportunity | Docker Base Images Unpinned (Supply Chain Risk) *[cross-ref: SEC-014]* |
| OPS-008 | — | Docker | Informational | Docker Compose Publishes DB Port to `127.0.0.1` (Local-Only) *[not a defect]* |
| OPS-009 | Medium | Docker | Improvement Opportunity | No Production Docker Compose Override |
| OPS-010 | Low | Docker | Improvement Opportunity | Docker Image Size Not Optimized |
| OPS-011 | Low | Docker | Improvement Opportunity | No Container Resource Limits Defined |
| OPS-012 | High | Env | Confirmed Defect | Missing Production-Required Environment Variables in `.env.example` |
| OPS-013 | High | Env | Confirmed Defect | Client/Server Env Exposure Boundary Relies on Convention Only |
| OPS-014 | Medium | Env | Confirmed Defect | `ALLOW_INDEXING` Build-Time Only, No Runtime Guard |
| OPS-015 | Medium | Env | Improvement Opportunity | Weak Default Password in `.env.example` |
| OPS-016 | Low | Env | Improvement Opportunity | No Environment-Specific Configuration Files |
| OPS-017 | High | Docker | Confirmed Defect | App Container Missing Health Check |
| OPS-018 | — | Docker | Confirmed Good | Non-Root User Correctly Implemented |
| OPS-019 | — | Docker | Confirmed Good | Multi-Stage Build Correctly Implemented |
| OPS-020 | — | Docker | Confirmed Good | Standalone Output Enabled |
| OPS-021 | Low | Docker | Improvement Opportunity | `.dockerignore` Could Be More Comprehensive |
| OPS-022 | Low | Docker | Potential Risk | No Image Vulnerability Scanning in CI *[depends on OPS-001]* |
| OPS-025 | High | CI/CD | Confirmed Defect | No Dependency Management Automation |
| OPS-026 | High | CI/CD | Confirmed Defect | No Secret Scanning |
| OPS-027 | High | CI/CD | Confirmed Defect | No Container Image Build and Scan in CI |
| OPS-028 | Medium | CI/CD | Potential Risk | No Branch Protection Rules Configured *[GitHub settings]* |
| OPS-029 | Medium | CI/CD | Improvement Opportunity | No Release / Versioning Process |
| OPS-030 | Low | CI/CD | Improvement Opportunity | No Test Suite / Test Pipeline |
| OPS-033 | Medium | Monitoring | Improvement Opportunity | No Performance Monitoring (APM) |
| OPS-034 | Medium | Monitoring | Improvement Opportunity | No Uptime / Synthetic Monitoring |
| OPS-035 | Low | Monitoring | Potential Risk | Sensitive Information Potentially in Logs |
| OPS-037 | High | Health | Improvement Opportunity | No Graceful Shutdown Handling |
| OPS-038 | High | Health | Potential Risk | Database Connection Pool Sizing Unverified for Production *[unverified prod config]* |
| OPS-039 | Medium | Health | Improvement Opportunity | No Circuit Breaker / Retry Logic for External Dependencies |
| OPS-040 | Medium | Health | Improvement Opportunity | No Request Timeout Configuration |
| OPS-041 | Low | Health | Improvement Opportunity | No Chaos Engineering / Failure Injection Testing |
| OPS-042 | High | Backup | Production-Readiness Gate | Production Backup/PITR Configuration Not Documented or Verified (DB-041) |
| OPS-043 | High | Backup | Confirmed Defect | No Application-Level Backup for R2 and Infrastructure Configuration |
| OPS-044 | Medium | Backup | Improvement Opportunity | No Disaster Recovery Runbook |
| OPS-045 | Medium | Backup | Improvement Opportunity | No Database Migration Rollback Procedure |
| OPS-046 | Low | Backup | Potential Risk | No Backup Encryption Verification |
| OPS-047 | High | ProdReady | Confirmed Defect | Content Security Policy Missing (SEC-004) |
| OPS-048 | High | ProdReady | Confirmed Defect (Local Config) | Supabase Auth `secure_password_change` Disabled in Local Config (SEC-011) |
| OPS-048-PROD | High | ProdReady | Potential Risk | Production Supabase Auth `secure_password_change` Not Verified |
| OPS-049 | High | ProdReady | Potential Risk | Google OAuth Credentials Management Unverified (POT-SEC-002) |
| OPS-050 | High | ProdReady | Potential Risk | Cloudflare R2 Bucket Permissions and CORS Unverified (POT-SEC-003) |
| OPS-051 | High | ProdReady | Potential Risk | Production Email Provider and Config Unverified (POT-SEC-004) |
| OPS-052 | Medium | ProdReady | Improvement Opportunity | No API Versioning (SEC-010) |
| OPS-053 | Medium | ProdReady | Confirmed Defect | In-Memory Rate Limiting Doesn't Scale (SEC-001) |
| OPS-054 | Medium | ProdReady | Confirmed Defect | CSRF Protection via Origin Header Only (SEC-002) |
| OPS-055 | Medium | ProdReady | Confirmed Defect | Probabilistic Rate Limit Cleanup (SEC-009, DB-040) |
| OPS-056 | Low | ProdReady | Improvement Opportunity | Duplicate `slugify` Utility |
| OPS-057 | Low | ProdReady | Improvement Opportunity | No Bundle Analysis in CI (PERF-005) |
| OPS-058 | Low | ProdReady | Improvement Opportunity | Tiptap Editor Bundle Size (PERF-001) |
| OPS-059 | Low | ProdReady | Confirmed Defect | `marked` Leak Risk to Client Bundle (PERF-004) |
| OPS-043-PROD | High | Backup | Potential Risk | Production R2 Versioning and Infrastructure Backup Not Verified |

**Consolidated / Cross-Referenced Duplicate Findings:**
- OPS-001 consolidates OPS-023 (No Automated Build/Lint/Type-Check/Test) — OPS-001 covers CI pipeline.
- OPS-002 consolidates OPS-036 (No Application Health Check Endpoint).
- OPS-003 consolidates OPS-031 (No Structured Logging Library) and OPS-032 (No Error Tracking/Exception Monitoring).
- OPS-005 consolidates OPS-024 (No Deployment Workflow) — OPS-005 covers deployment pipeline.
- OPS-007 cross-references SEC-014 (Phase 3) — same finding.

**Final Severity & Classification Totals:**

| Classification | Critical | High | Medium | Low | Total |
|----------------|----------|------|--------|-----|-------|
| Confirmed Defect | 2 | 11 | 4 | 1 | 18 |
| Improvement Opportunity | 0 | 1 | 10 | 10 | 21 |
| Potential Risk | 0 | 7 | 2 | 3 | 12 |
| Production-Readiness Gate | 0 | 1 | 0 | 0 | 1 |
| Confirmed Good / Informational | 0 | 0 | 0 | 0 | 4 |
| **Total** | **2** | **20** | **16** | **14** | **56** |

**Actionable Findings (Defects + Improvements + Potential Risks + Gates):** 52
**Positive Observations (Confirmed Good / Informational):** 4
**Potential Risks Requiring Production Verification:** 14 (12 in table + 2 from cross-phase refs)
**Production Areas Requiring Verification:** 14

---

## 12. Potential Risks Requiring Verification

These issues could not be confirmed as defects from static analysis alone but warrant runtime verification or production access.

| ID | Area | Risk Description | Verification Needed |
|----|------|------------------|---------------------|
| POT-OPS-001 | Deployment | Production hosting provider and deployment method unknown | Confirm hosting provider (Vercel, AWS, GCP, etc.) and deployment process |
| POT-OPS-002 | Secrets | Production environment variables not verified | Audit production env vars in hosting provider / secret manager |
| POT-OPS-003 | Database | Supabase production pooler limits and config unknown | Check Supabase dashboard: pooler size, max connections, PITR status |
| POT-OPS-004 | Database | Production backup/PITR actually enabled and tested | Verify in Supabase dashboard; perform test restore to staging |
| POT-OPS-005 | Storage | Cloudflare R2 bucket policy, CORS, versioning, lifecycle unknown | Audit R2 bucket configuration in Cloudflare dashboard |
| POT-OPS-006 | Auth | Production Supabase Auth config (JWT expiry, refresh rotation, password policy) | Compare production settings against local `supabase/config.toml` |
| POT-OPS-007 | Auth | Google OAuth credentials and redirect URIs in production | Verify in Google Cloud Console and Supabase dashboard |
| POT-OPS-008 | Email | Production email provider, SPF/DKIM/DMARC, deliverability | Send test emails; check headers; verify rate limits |
| POT-OPS-009 | Network | Production TLS/SSL configuration, HSTS preload, CAA records | Test with SSL Labs; check `Strict-Transport-Security` preload |
| POT-OPS-010 | Network | CDN/WAF configuration (Cloudflare, Vercel Edge, etc.) | Verify DDoS protection, rate limiting, bot management |
| POT-OPS-011 | Scaling | Horizontal scaling behavior untested (Vercel functions, container replicas) | Load test with multiple instances; verify rate limiting, session affinity |
| POT-OPS-012 | Reliability | Graceful shutdown, SIGTERM handling, connection draining untested | Simulate deploy/scale-down; verify in-flight request completion |
| POT-OPS-013 | Observability | Log aggregation, retention, query performance in production | Verify log pipeline (stdout → Loki/CloudWatch/Datadog) works at scale |
| POT-OPS-014 | Security | Dependency vulnerabilities in production image (Node, Alpine, npm) | Scan production image with Trivy/Grype; patch base image digest |

---

## 13. Recommended Priorities

### P0 — Immediate (Production Blockers — Fix Before Any Launch)

| # | Finding | Effort | Impact |
|---|---------|--------|--------|
| 1 | **OPS-001** Create CI/CD pipeline (GitHub Actions) | 2-3 days | Enables all other automation |
| 2 | **OPS-002** Add `/api/health` endpoint | 4 hours | Required for load balancer, monitoring, zero-downtime deploy |
| 3 | **OPS-003** Add structured logging (pino) + Sentry error tracking | 1-2 days | Visibility into production errors |
| 4 | **OPS-004** Implement production secrets management | 1 day | Prevents secret leakage, enables automation |
| 5 | **OPS-005** Define and document hosting provider + deployment process | 1-2 days | Reproducible deployments |
| 6 | **OPS-042** Verify Supabase backup/PITR configuration | 2 hours (access) | Confirms data recoverability |
| 7 | **OPS-047** Implement CSP (start with Report-Only) | 1 day | Defense-in-depth against XSS |

**Additional P0 Security/Configuration Action (Not a Production Blocker):**
| # | Finding | Effort | Impact |
|---|---------|--------|--------|
| 8 | **OPS-048** Fix local `supabase/config.toml` (`secure_password_change = true`); verify production (OPS-048-PROD) | 30 min (local) + access (prod) | Prevents account takeover via session hijacking |

### P1 — High (First Sprint After Launch)

| # | Finding | Effort | Impact |
|---|---------|--------|--------|
| 9 | **OPS-012** Complete `.env.example` with all production vars | 2 hours | Developer onboarding, deployment completeness |
| 10 | **OPS-013** Add runtime env validation (zod/@t3-oss/env-nextjs) | 4 hours | Prevents missing/leaked config at startup |
| 11 | **OPS-017** Add Docker healthcheck (depends on OPS-002) | 2 hours | Container orchestration readiness |
| 12 | **OPS-025** Configure Dependabot + `npm audit` in CI | 2 hours | Automated dependency security |
| 13 | **OPS-026** Add secret scanning to CI | 2 hours | Prevents secret commits |
| 14 | **OPS-027** Add Docker build + Trivy scan to CI | 4 hours | Container security |
| 15 | **OPS-043** Enable R2 versioning + lifecycle rules | 2 hours | Object recovery |
| 16 | **OPS-053** Move rate limiting to shared Postgres/Redis | 2 days | Horizontal scaling correctness |
| 17 | **OPS-054** Implement double-submit CSRF tokens | 1 day | Stronger upload protection |
| 18 | **OPS-055** Replace probabilistic cleanup with pg_cron job | 4 hours | Rate limit table stability |

### P2 — Medium (Next Sprint)

| # | Finding | Effort | Impact |
|---|---------|--------|--------|
| 19 | **OPS-007** Pin Docker base images to digests | 2 hours | Supply chain security |
| 20 | **OPS-009** Create `docker-compose.prod.yml` | 4 hours | Production container deployment |
| 21 | **OPS-014** Add runtime `noindex` guard for non-production | 2 hours | Prevents pre-launch indexing |
| 22 | **OPS-028** Configure branch protection rules | 30 min (GitHub UI) | Enforces quality gates |
| 23 | **OPS-029** Add release/versioning process (changesets) | 1 day | Deployment traceability |
| 24 | **OPS-037** Add `dumb-init` for graceful shutdown | 2 hours | Zero-downtime deploy reliability |
| 25 | **OPS-039** Add retry/circuit breaker for external deps | 1 day | Resilience to transient failures |
| 26 | **OPS-040** Configure request timeouts | 2 hours | Resource exhaustion protection |
| 27 | **OPS-045** Document migration rollback procedure | 4 hours | Schema change safety |
| 28 | **OPS-052** Add API versioning (`/api/v1/`) | 1 day | Backward compatibility |
| 29 | **OPS-058** Dynamic import Tiptap editor | 4 hours | Admin bundle size |
| 30 | **OPS-059** Fix `marked` client leak risk | 2 hours | Bundle hygiene |

### P3 — Low (Backlog)

| # | Finding | Effort | Impact |
|---|---------|--------|--------|
| 31 | **OPS-010** Optimize Docker image size | 2 hours | Faster deploys, smaller attack surface |
| 32 | **OPS-011** Add container resource limits | 2 hours | Noisy neighbor protection |
| 33 | **OPS-015** Fix weak default password in `.env.example` | 15 min | Hygiene |
| 34 | **OPS-016** Create env-specific example files | 1 hour | Config parity |
| 35 | **OPS-021** Improve `.dockerignore` | 15 min | Build performance |
| 36 | **OPS-030** Add unit/E2E test suite | 3-5 days | Regression prevention |
| 37 | **OPS-033** Add performance monitoring (APM) | 2 hours | Performance visibility |
| 38 | **OPS-034** Add uptime/synthetic monitoring | 2 hours | Downtime detection |
| 39 | **OPS-035** Implement log redaction | 2 hours | Log security |
| 40 | **OPS-041** Schedule chaos engineering game days | 1 day/quarter | Failure mode knowledge |
| 41 | **OPS-044** Create disaster recovery runbook | 2 days | Incident response readiness |
| 42 | **OPS-046** Verify backup encryption | 1 hour (access) | Data at rest protection |
| 43 | **OPS-056** Deduplicate `slugify` | 30 min | Code hygiene |
| 44 | **OPS-057** Add bundle analyzer to CI | 2 hours | Performance regression detection |

---

## 14. Areas That Could Not Be Verified

Due to audit scope (read-only, no production access), the following could not be verified:

| Area | Reason | Risk if Misconfigured |
|------|--------|----------------------|
| Production hosting provider & deployment | Not in repo; no IaC | Unknown deployment process, no rollback |
| Production environment variables | `.env.local` gitignored; prod unknown | Secrets exposure, missing config, misconfiguration |
| Supabase production Auth config | Local `config.toml` only | Weaker password/OTP/session settings (`POT-SEC-001`) |
| Google OAuth credentials | Env vars only; not in repo | OAuth hijacking, unauthorized redirects (`POT-SEC-002`) |
| Cloudflare R2 bucket policy | Not in repo | Public write, overly permissive CORS (`POT-SEC-003`) |
| Production email provider & config | Not in repo (SendPulse proposed) | OTP delivery failures, email spoofing (`POT-SEC-004`) |
| CDN/WAF configuration | Not in repo | Missing DDoS protection, rate limiting |
| TLS/SSL configuration | Docker/Next.js defaults only | Weak ciphers, missing HSTS preload |
| Database encryption/SSL | Local Docker only; prod unknown | Data in transit/at rest exposure |
| Backup/encryption at rest | Not in repo | Data exposure if storage compromised (`DB-041`) |
| CI/CD pipeline security | `.github/` not inspected in depth | Supply chain, secret leakage |
| Supabase pooler limits | Local only; prod unknown | Connection exhaustion (`DB-034`, `POT-DB-006`) |
| Actual cache hit rates | No monitoring | Unknown DB load at scale |
| Horizontal scaling behavior | Single-instance local only | Rate limiting bypass, session issues |

---

## 15. Final Operations and Infrastructure Assessment

### Overall Rating: **NOT PRODUCTION READY** — Multiple Critical Blockers

The PhonePhotography.in **application codebase** is well-architected with strong security (Phase 3: GOOD), good performance practices (Phase 2), and solid database design (Phase 4: GOOD). However, the **operational infrastructure** has **7 unique production-readiness blockers** that must be resolved before any production launch.

### Production-Readiness Blockers Summary (7 Unique Issues):
1. **No CI/CD pipeline** — Zero automation for build, test, deploy (OPS-001)
2. **No health check endpoint** — Load balancers cannot route safely (OPS-002)
3. **No monitoring/observability** — Blind in production (OPS-003)
4. **No secrets management verified** — Production credentials unverified (OPS-004)
5. **No deployment process** — Hosting provider unknown, manual only (OPS-005)
6. **No backup verification** — Data recoverability unconfirmed (OPS-042)
7. **Security config gaps** — CSP missing (OPS-047)

### Conditional Approval Path:
If the team addresses all **P0 items** (Section 13) and verifies all **POT-OPS items** (Section 12) with production access, the application can be considered ready for **staged rollout** (canary → progressive rollout) with enhanced monitoring.

### Recommended Next Steps:
1. **Week 1:** Implement CI/CD (OPS-001), health endpoint (OPS-002), Sentry + pino (OPS-003)
2. **Week 2:** Secrets management (OPS-004), hosting decision + deployment workflow (OPS-005), backup verification (OPS-042)
3. **Week 3:** Security hardening (CSP, secure_password_change, rate limiting, CSRF), Docker production compose
4. **Week 4:** Runbook, load test, staged rollout with canary

### Confirmation
**No code, configuration, infrastructure, or data was modified during this audit.** All findings are based on static analysis of the repository at `C:\Users\shubi\OneDrive\Desktop\PhonePhotography` as of 2026-12-07.

---

**Report Prepared By:** Operations & Infrastructure Audit (Phase 5)
**Date:** 2026-12-07
**Status:** Complete — 18 confirmed defects, 21 improvement opportunities, 12 potential risks requiring verification, 1 production-readiness gate, 4 positive/informational observations, 14 unverified production areas
**Next Step:** Remediation Implementation (P0 items first)