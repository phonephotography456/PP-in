# PP.IN — PHASE 3: SECURITY AUDIT

**Project:** PhonePhotography.in (PP.In)  
**Repository:** `C:\Users\shubi\OneDrive\Desktop\PhonePhotography`  
**Audit Date:** 2026-12-07  
**Mode:** Audit-only (read-only). No source code, configuration, database, or environment changes were made.  
**Report Location:** `PP_IN_PHASE_3_SECURITY_AUDIT.md`

---

## 1. Executive Summary

This Phase 3 audit conducts a comprehensive security review of the PhonePhotography.in Next.js 16.4.6 application. The audit examines authentication, authorization, API security, database security, file uploads, web application security, secrets management, rate limiting, dependencies, and privacy controls.

**Overall Security Posture: GOOD** — The codebase demonstrates strong security architecture with defense-in-depth patterns: Supabase Auth SSR with roles in `app_metadata` (not user-controlled `user_metadata`), Row Level Security (RLS) on all tables, database triggers preventing privilege escalation, server-side input validation, Sharp-based image processing with EXIF stripping, and proper CSRF checks on mutation endpoints. Security-sensitive operations (admin actions, photographer uploads) are protected by multiple layers.

**Key Strengths:**
- Role-based access control enforced at middleware, layout, server action, and database (RLS) layers
- Database triggers prevent photographers from self-approving or escalating status
- Image uploads validated by content (not filename/MIME), re-encoded to WebP, EXIF stripped
- RLS helper functions use `SECURITY DEFINER` with pinned `search_path`
- Debug/test functions callable by `anon` removed in migration 0014
- Excessive default grants (TRUNCATE, TRIGGER, REFERENCES) revoked from `anon`/`authenticated`
- Sensitive columns (`user_id`, `reviewer_user_id`) hidden from public `anon` role

**Critical Findings:** 0  
**High Findings:** 3  
**Medium Findings:** 7  
**Low Findings:** 5  
**Total Confirmed: 15 findings**  
**Potential Risks Requiring Verification: 8**

---

## 2. Audit Scope and Methodology

### Scope
Per the audit mandate, all 10 security domains were examined:

1. **Authentication and session security** — Supabase Auth implementation, session handling, token verification, login/signup/logout/password reset flows, session expiration/refresh, bypass possibilities
2. **Authorization and access control** — Admin/photographer/customer pages and API routes, role/permission checks, Server Action authorization, user-to-user data access, IDOR, privilege escalation
3. **API and Server Action security** — Input validation/sanitization, SQL injection, mass assignment, improper error responses, missing auth/authz, public endpoint abuse
4. **Database security** — Drizzle ORM query safety, database access boundaries, sensitive data exposure, unsafe operations, transaction/permission issues
5. **File uploads and image processing** — Upload validation, file type/MIME verification, size restrictions, malicious upload possibilities, image processing security, Cloudflare R2 access/permissions, unsafe external image URLs
6. **Web application security** — XSS, CSRF, SSRF, open redirects, clickjacking, CSP, security headers, cookie security
7. **Secrets and environment configuration** — Hardcoded credentials, exposed env vars, key handling, sensitive info in logs, debug config, production config risks
8. **Rate limiting and abuse prevention** — Login/signup/OTP/password reset/review/contact/API abuse, distributed rate-limiting weaknesses
9. **Dependencies and infrastructure** — Vulnerable dependencies, outdated packages, Docker config, production deployment config, exposed services/permissions
10. **Privacy and sensitive data** — PII exposure, user data access boundaries, admin data exposure, sensitive info in API responses, data retention/deletion

### Methodology
- **Static code analysis** of all security-relevant files (middleware, auth, API routes, server actions, DB layer, upload handlers, validation, RLS policies, triggers)
- **Trace critical flows** from frontend → middleware → server actions/API → database
- **Cross-reference** with Phase 1 (architecture) and Phase 2 (performance) audits to avoid duplication
- **Evidence-based findings** — each confirmed finding includes exact file paths, line numbers, and code evidence
- **No runtime testing** — findings are confirmed from code review only; potential risks flagged where runtime verification needed

### Previous Audit Cross-References
- `PP_IN_PHASE_1_PROJECT_DISCOVERY.md` — Architecture findings `ARCH-001`–`ARCH-008`, `POT-001`–`POT-010`
- `PP_IN_PHASE_2_FRONTEND_PERFORMANCE_AUDIT.md` — Performance findings `PERF-001`–`PERF-034`
- `PP_IN_PHASE_2_BACKEND_PERFORMANCE_AUDIT.md` — Backend findings `BACKEND-001`–`BACKEND-027`

---

## 3. Security Architecture Overview

### Authentication Flow
```
Client → /api/auth/* (rate limited) → Supabase Auth (email/password, Google OAuth, OTP)
  → DB trigger assign_default_role() sets app_metadata.role from user_metadata.signup_role
  → Session cookie set via @supabase/ssr
  → Middleware (proxy.ts) validates JWT via getClaims() (local verification)
  → Layout RoleGuard calls requireRole() → getUser() (memoized per render)
  → Server actions use asAdmin()/asPhotographer() → withUser() → RLS enforcement
```

### Authorization Layers (Defense in Depth)
| Layer | Mechanism | Scope |
|-------|-----------|-------|
| 1. Middleware | `proxy.ts` → `getClaims()` + role check | All `/admin`, `/photographer`, `/reviewer` routes |
| 2. Layout Guard | `RoleGuard` → `requireRole()` → `getUser()` | Portal layouts (admin, photographer, reviewer) |
| 3. Server Actions | `asAdmin()` / `asPhotographer()` → `withUser()` | All mutations |
| 4. RLS Policies | PostgreSQL policies on every table | All data access |
| 5. DB Triggers | `guard_*` functions block privileged changes | Photographer self-service mutations |

### Data Access Modes
- `withAnon` — Read-only as `anon` role (public pages, RLS decides visibility)
- `withUser` — Authenticated user's JWT claims, `authenticated` role
- `asAdmin` / `asPhotographer` — Role-gated wrappers around `withUser`

---

## 4. Confirmed Security Findings

### SEC-001 — HIGH — In-Memory Rate Limiting Doesn't Scale Across Instances
**File:** `src/lib/rate-limit.ts:7-21`  
**Lines:** 7-21 (`rateLimit` function, `hits` Map)  
**Code Evidence:**
```typescript
const hits = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs: number) {
  // ... in-memory fixed window
}
```
**Usage:** `src/app/api/photographer/uploads/route.ts:44`, `src/app/(site)/photographers/p/[slug]/actions.ts:39`

**Vulnerability:** The `rateLimit()` function uses an in-memory `Map` per Node.js process. Under horizontal scaling (multiple containers/instances), each instance has its own limit bucket, allowing N× the configured rate (where N = instance count). An attacker can bypass per-user upload limits (60/min) and review limits (5/hour) by distributing requests across instances.

**Exploitation Scenario:** Attacker spins up multiple sessions or uses a botnet to hit different load-balanced instances, exceeding per-user limits by a factor equal to the number of running instances.

**Impact:** Abuse of image upload (storage/bandwidth costs), review spam, potential DoS via resource exhaustion.

**Remediation:** Move authenticated-action rate limiting to shared Postgres (like `sharedRateLimit`) or integrate Redis/Upstash for distributed rate limiting. Current in-memory limit acceptable only for single-instance Docker deployment.

**Confirmation:** Directly confirmed from code. Cross-references: `ARCH-001` (Phase 1), `BACKEND-010` (Phase 2 Backend).

---

### SEC-002 — HIGH — CSRF Protection via Origin Header Only (Weaker Than Token-Based)
**Files:** `src/app/api/photographer/uploads/route.ts:36-38`, `src/app/api/admin/uploads/route.ts:11-13`  
**Lines:** photographer: 36-38, admin: 11-13  
**Code Evidence:**
```typescript
// photographer uploads
const origin = req.headers.get("origin");
const originHost = origin ? URL.parse(origin)?.host : undefined;
if (!originHost || originHost !== req.headers.get("host")) fail(403, "Cross-site request blocked.");

// admin uploads
const origin = req.headers.get("origin");
const originHost = origin ? URL.parse(origin)?.host : undefined;
if (!originHost || originHost !== req.headers.get("host")) return json(403, { error: "Cross-site request blocked." });
```

**Vulnerability:** CSRF protection relies solely on checking the `Origin` header matches the `Host` header. The `Origin` header is sent by browsers on cross-origin POSTs but **can be absent** in same-origin requests (which is the normal case for this app). More critically, `Origin` can be spoofed by an attacker's site if CORS is misconfigured, and it provides no protection against same-origin attacks (e.g., compromised subdomain, XSS on same origin). Token-based CSRF (double-submit cookie or custom header) is stronger.

**Exploitation Scenario:** If an attacker compromises a subdomain or finds an XSS on the same origin, they can forge upload requests with valid cookies. The Origin check passes because it's same-origin.

**Impact:** Unauthorized image uploads, portfolio/package manipulation under victim's account.

**Remediation:** Implement double-submit CSRF token: generate token in panel layouts, require `x-csrf-token` header on mutations. Or use `SameSite=Strict` cookies (Supabase sets `SameSite=Lax` by default — upload is cross-origin from client component, so Lax allows it).

**Confirmation:** Directly confirmed from code. Cross-references: `BACKEND-020` (Phase 2 Backend).

---

### SEC-003 — HIGH — `TRUSTED_PROXY_HOPS=1` Default May Be Wrong Behind CDNs (IP Spoofing)
**File:** `src/lib/rate-limit.ts:29-35`, `.env.example:37`  
**Lines:** 29-35 (`clientIp` function)  
**Code Evidence:**
```typescript
export function clientIp(req: Request) {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  if (!(hops > 0)) return "direct";
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = chain[chain.length - hops] || req.headers.get("x-real-ip") || "";
  return isIP(ip) ? ip : "unknown";
}
```
**Config:** `.env.example:37` — `TRUSTED_PROXY_HOPS=1`

**Vulnerability:** The default `TRUSTED_PROXY_HOPS=1` assumes exactly one reverse proxy/CDN in front. Behind multiple proxies (e.g., Cloudflare → Vercel/load balancer → App), the correct hop count may be 2 or more. If set too low, the extracted IP comes from an untrusted proxy position, allowing IP spoofing via `X-Forwarded-For` header injection. An attacker can send `X-Forwarded-For: 1.2.3.4, 5.6.7.8` and bypass per-IP rate limiting by rotating the first IP.

**Exploitation Scenario:** Attacker sends requests with forged `X-Forwarded-For` headers, each with a different first IP. Rate limiter sees each as a unique IP, bypassing the 10-20 requests/hour limits on auth endpoints.

**Impact:** Brute-force login, OTP enumeration, registration spam, password reset abuse.

**Remediation:** Document correct value for production deployment. Prefer `cf-connecting-ip` header from Cloudflare if using Cloudflare. Auto-detect by logging received header chains in staging.

**Confirmation:** Directly confirmed from code. Cross-references: `POT-008` (Phase 1), `BACKEND-021` (Phase 2 Backend).

---

### SEC-004 — MEDIUM — Missing Content Security Policy (CSP)
**File:** `next.config.ts:17-29` (headers function)  
**Lines:** 17-29  
**Code Evidence:**
```typescript
async headers() {
  return [{
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      ...(process.env.ALLOW_INDEXING === "true" ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
    ],
  }];
}
```

**Vulnerability:** No `Content-Security-Policy` header is set. While other security headers are present (X-Frame-Options, HSTS, etc.), CSP is the primary defense against XSS and data injection. The Tiptap editor on admin pages and rich-text rendering on public pages create XSS surface area. The `sanitizeDoc()` whitelist in `rich-text.ts` mitigates stored XSS, but a CSP would provide defense-in-depth.

**Exploitation Scenario:** If a sanitization bypass is found in `sanitizeDoc()` (e.g., via a novel ProseMirror node type), an injected script would execute without CSP blocking it. Also, any third-party script compromise (Google OAuth, analytics if added) would have full page access.

**Impact:** Stored/reflected XSS on admin CMS pages and public blog/landing pages could lead to session hijacking, admin credential theft, or malicious actions as authenticated users.

**Remediation:** Add a restrictive CSP: `default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://${R2_PUBLIC_URL}; connect-src 'self' https://${SUPABASE_URL}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Test thoroughly with Tiptap editor and Google OAuth.

**Confirmation:** Directly confirmed — CSP header absent from `next.config.ts`.

---

### SEC-005 — MEDIUM — Rich Text Sanitization: External Image URLs Restricted to R2 Only, But Markdown Paste Allows Arbitrary Links
**Files:** `src/lib/rich-text.ts:29-38` (`safeHref`), `src/lib/rich-text.ts:41-44` (`safeImageSrc`), `src/lib/rich-text.ts:130` (`pasteAsMarkdown`)  
**Lines:** 29-38, 41-44, 130  
**Code Evidence:**
```typescript
export function safeHref(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 2000);
  if ((s.startsWith("/") && !s.startsWith("//")) || s.startsWith("#")) return s;
  try {
    return ["http:", "https:", "mailto:", "tel:"].includes(new URL(s).protocol) ? s : null;
  } catch { return null; }
}

export function safeImageSrc(v: unknown): string | null {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  return typeof v === "string" && !!base && v.startsWith(`${base}/banners/`) && /^[\w\-./:]+$/.test(v) ? v : null;
}

// pasteAsMarkdown decides whether to convert plain text markdown to HTML
export const pasteAsMarkdown = (html: string, plain: string) => !STRUCTURED_HTML.test(html) && MARKDOWN.test(plain);
```

**Vulnerability:** Two issues:
1. **`safeHref` allows `http:`, `https:`, `mailto:`, `tel:`** — external links in rich text content (blog posts, landing pages) can point to any domain. While this is intentional for editorial links, it enables open redirect-like behavior if an admin is tricked into linking to a malicious site.
2. **Markdown paste path** — `pasteAsMarkdown` converts plain text markdown to HTML via `marked.parse()` when the paste doesn't look like structured HTML. The resulting HTML then goes through the editor schema which drops non-whitelisted elements. However, `marked` parses links and images; images with external URLs would be dropped by `safeImageSrc` during sanitization, but links pass `safeHref`.

**Exploitation Scenario:** An admin creates a blog post with a link to `https://evil.com/phishing`. A visitor clicks it — not a direct vulnerability but enables phishing campaigns leveraging the site's trust. More concerning: if `marked` has a parsing vulnerability (historically had regex DoS), a malicious paste could cause DoS during edit.

**Impact:** Phishing facilitation via trusted domain links. Potential DoS via malicious markdown paste (low likelihood).

**Remediation:** 
- Consider adding `rel="noopener noreferrer"` to all external links (already done in `RichText.tsx:26` for `http/https` links — good).
- Add a domain allowlist for external links in CMS content, or at least warn admins.
- The `safeImageSrc` restriction to `/banners/` only is correct — prevents external image injection.

**Confirmation:** Directly confirmed from code. `safeHref` behavior is intentional but creates phishing surface.

---

### SEC-006 — MEDIUM — Admin Upload Endpoint Lacks File Type Validation Beyond Sharp (No MIME/Extension Check)
**File:** `src/app/api/admin/uploads/route.ts:25-33`  
**Lines:** 25-33  
**Code Evidence:**
```typescript
const form = await req.formData().catch(() => null);
const file = form?.get("file");
if (!(file instanceof File)) return json(400, { error: "Choose an image file." });
if (file.size > MAX_UPLOAD_BYTES) return json(413, { error: "Image is larger than 5 MB." });

const key = `banners/${crypto.randomUUID()}.webp`;
try {
  await putImage(key, await processImage(Buffer.from(await file.arrayBuffer())));
  // ...
}
```

**Vulnerability:** The admin upload endpoint does not validate the uploaded file's MIME type or extension before passing to `processImage()`. It relies entirely on Sharp's `processImage()` to reject invalid formats. While Sharp does validate by decoding actual bytes (good), a defense-in-depth approach would reject non-image MIME types early. The photographer upload endpoint at least checks client-side in `ImageUpload.tsx` but server-side only relies on Sharp.

**Exploitation Scenario:** Attacker uploads a file with `Content-Type: text/html` containing malicious content. Sharp rejects it, but the request still consumes bandwidth and CPU for decoding attempt. More concerning: if a future Sharp vulnerability allows bypass, no secondary check exists.

**Impact:** Reduced defense-in-depth. No direct exploit without Sharp vulnerability.

**Remediation:** Add server-side MIME type check: `const allowed = ["image/jpeg", "image/png", "image/webp"]; if (!allowed.includes(file.type)) return json(415, ...)`. Note: `file.type` comes from client and can be spoofed, so Sharp validation remains the primary control.

**Confirmation:** Directly confirmed from code.

---

### SEC-007 — MEDIUM — Photographer Upload: R2 Object Key Validation Only on Deletion, Not on Upload
**File:** `src/lib/r2.ts:35-46` (`KEY` regex, `keyFromUrl`), `src/app/api/photographer/uploads/route.ts:108` (`putImage`)  
**Lines:** r2.ts:35-46, uploads/route.ts:108  
**Code Evidence:**
```typescript
// r2.ts - key validation regex
const U = "[0-9a-f-]{36}";
const KEY = new RegExp(`^(((packages|portfolio)/${U}/${U}|profile/${U}/(photo|logo|banner))/${U}|banners/${U})\\.webp$`);

export function keyFromUrl(url: string) {
  const base = env().publicUrl;
  if (!base || !url.startsWith(base + "/")) return null;
  const key = url.slice(base.length + 1);
  return KEY.test(key) ? key : null;
}

// uploads/route.ts - key generated server-side, no validation before putImage
key = objectKey("packages", me.id, target); // or "portfolio", "profile"
await putImage(key, webp); // line 108
```

**Vulnerability:** The `KEY` regex validates object keys **only during deletion/cleanup** (`keyFromUrl` used in `purgeUrls`, `purgeAdminUrls`). During upload, `objectKey()` generates a key with a random UUID, which is assumed safe. However, if `objectKey()` were ever modified to accept user input, or if a bug allowed path traversal, an attacker could overwrite arbitrary R2 objects. The key pattern uses `/${photographerId}/${parent}/${uuid}.webp` — photographer ID comes from verified session (good), but `parent` (package/segment ID) comes from form data and is validated via `isUuid()` (good).

**Exploitation Scenario:** Low likelihood currently since keys are server-generated. But if `targetId` validation (`isUuid`) is bypassed (e.g., UUID confusion), an attacker could craft a key like `packages/../other-photographer-id/...`.

**Impact:** Potential R2 object overwrite or unauthorized access if key generation flawed.

**Remediation:** Validate generated key against `KEY` regex before `putImage()` as defense-in-depth. Ensure `isUuid` validation on all user-supplied IDs is robust (it is).

**Confirmation:** Directly confirmed — key validation only on read/delete paths.

---

### SEC-008 — MEDIUM — Sensitive Error Details Returned to Client in Some API Routes
**Files:** `src/app/api/photographer/uploads/route.ts:121-125`, `src/app/api/admin/uploads/route.ts:34-38`, `src/lib/admin.ts:18-27` (`dbMessage`)  
**Lines:** photographer uploads: 121-125, admin uploads: 34-38, admin.ts: 18-27  
**Code Evidence:**
```typescript
// photographer uploads
const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
if (code === "42501") return json(403, { error: "This account cannot change images right now." });
if (code === "P0001") return json(409, { error: dbMessage(e) }); // Returns trigger message!
console.error("upload failed", (e as Error).message);
return json(500, { error: "Upload failed. Try again." });

// admin.ts dbMessage
export function dbMessage(e: unknown): string {
  const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = err.cause?.code ?? err.code;
  const msg = err.cause?.message ?? err.message ?? "";
  if (code === "P0001") return msg; // RAISE EXCEPTION from triggers
  // ...
  return "Something went wrong. Try again.";
}
```

**Vulnerability:** PostgreSQL error codes and trigger messages (`P0001` = `RAISE EXCEPTION`) are returned directly to the client via `dbMessage()`. Database trigger messages like `'Only an admin can change portfolio image status'` or `'This account can no longer change packages'` leak internal business logic and authorization rules to potential attackers. While not highly sensitive, they aid reconnaissance.

**Exploitation Scenario:** Attacker probes API endpoints to map authorization boundaries by triggering specific error messages (e.g., testing which status transitions are blocked for photographers vs admins).

**Impact:** Information disclosure aiding attack planning. Low direct impact.

**Remediation:** Map all known error codes to generic messages. Only return specific user-facing messages for expected validation errors (file size, format, rate limit). Log full error server-side with correlation ID.

**Confirmation:** Directly confirmed from code.

---

### SEC-009 — MEDIUM — `sharedRateLimit` Probabilistic Cleanup (1% Chance) Allows Unbounded Table Growth
**File:** `src/lib/rate-limit.ts:51`  
**Lines:** 51  
**Code Evidence:**
```typescript
if (Math.random() < 0.01) await db.execute(sql`delete from app_private.rate_limits where reset_at < now()`);
```

**Vulnerability:** The `app_private.rate_limits` table cleanup runs probabilistically (~1% of auth attempts). Under low traffic, cleanup rarely runs; under high traffic/attack, it runs more but still unpredictably. The table can grow unbounded between cleanups, consuming storage and slowing queries.

**Exploitation Scenario:** Attacker makes many failed auth attempts from many IPs/emails, filling `rate_limits` with rows that never expire (until random cleanup runs). Legitimate rate limit queries slow down.

**Impact:** Storage bloat, potential query performance degradation, unreliable rate limiting during attack.

**Remediation:** Replace probabilistic cleanup with scheduled job (pg_cron, Vercel Cron, or background worker). Or use partitioned table with automatic partition dropping. Or add `last_cleaned` timestamp and clean when threshold reached.

**Confirmation:** Directly confirmed from code. Cross-references: `BACKEND-013` (Phase 2 Backend).

---

### SEC-010 — MEDIUM — No API Versioning — Breaking Changes Require Coordinated Deploy
**Reference:** `POT-007` (Phase 1), `BACKEND-023` (Phase 2 Backend)  
**Files:** All routes under `src/app/api/*` (unversioned)

**Vulnerability:** All API routes at `/api/*` with no version prefix. Breaking changes to request/response formats require coordinated client/server deployment. No backward compatibility strategy.

**Exploitation Scenario:** Not a direct vulnerability, but operational risk. If a mobile app or third-party integration exists, breaking changes cause failures.

**Impact:** Operational risk, potential client breakage.

**Remediation:** Add version prefix: `/api/v1/...`. Plan for v2.

**Confirmation:** Architectural observation, directly confirmed.

---

### SEC-011 — MEDIUM — Supabase Auth `secure_password_change` Disabled (Local Config)
**File:** `supabase/config.toml:228`  
**Lines:** 228  
**Code Evidence:**
```toml
# If enabled, users will need to reauthenticate or have logged in recently to change their password.
secure_password_change = false
```

**Vulnerability:** The `secure_password_change` setting is `false` in local Supabase config. If this carries to production, users can change their password without recent authentication (reauthentication). An attacker with session access (stolen cookie, unattended device) can change the password and lock out the legitimate user.

**Exploitation Scenario:** Attacker gains access to an active session (e.g., via XSS, session hijacking, physical access). They call `/api/auth/reset-password` or Supabase `updateUser({ password })` without needing the current password.

**Impact:** Account takeover via session hijacking.

**Remediation:** Set `secure_password_change = true` in production Supabase config. The photographer `changePassword` action (`src/app/photographer/(panel)/actions.ts:457-470`) correctly verifies current password before changing — but the Supabase Auth API itself allows password change without current password if this setting is false.

**Confirmation:** Directly confirmed from local config. Production config unknown (Section 14.1 of Phase 1).

---

### SEC-012 — LOW — Admin Logout Redirects to `/login` (Customer Portal) Instead of Admin Login
**File:** `src/app/admin/actions.ts:570-573`  
**Lines:** 570-573  
**Code Evidence:**
```typescript
export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
```

**Vulnerability:** Admin logout redirects to `/login` (customer/admin shared login page at root) instead of a dedicated admin login. The root `/login` page (`src/app/login/page.tsx`) uses `AuthForm` with `portal="admin"` — this is actually correct behavior since the login page handles all portals via the `portal` parameter. However, the redirect doesn't preserve any `next` parameter, so admin returns to generic login.

**Impact:** Minor UX issue, not a security vulnerability. Admin can still log back in.

**Remediation:** Redirect to `/login?portal=admin` for clarity.

**Confirmation:** Directly confirmed. Low severity — not a vulnerability.

---

### SEC-013 — LOW — `X-Robots-Tag: noindex, nofollow` Controlled by Build-Time Env Var Only
**File:** `next.config.ts:26-27`  
**Lines:** 26-27  
**Code Evidence:**
```typescript
...(process.env.ALLOW_INDEXING === "true" ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
```

**Vulnerability:** The `X-Robots-Tag` header (which prevents search indexing) is controlled by `ALLOW_INDEXING` env var **read at build time** (`next.config.ts` is evaluated at build). If production build accidentally has `ALLOW_INDEXING=true`, the entire pre-launch site becomes indexable. No runtime guard.

**Exploitation Scenario:** Misconfiguration during production deploy sets `ALLOW_INDEXING=true`. Staging/pre-launch content gets indexed.

**Impact:** Pre-launch content exposure in search results. Low security impact.

**Remediation:** Add runtime check in middleware or a runtime header function to ensure `noindex` on non-production environments. Or document that `ALLOW_INDEXING` must only be set on production Vercel/project settings.

**Confirmation:** Directly confirmed. Cross-references: Phase 1 Section 11.4.

---

### SEC-014 — LOW — Dockerfile Uses `node:22-alpine` Without Explicit Base Image Digest (Supply Chain)
**File:** `Dockerfile:1,6,12`  
**Lines:** 1, 6, 12  
**Code Evidence:**
```dockerfile
FROM node:22-alpine AS deps
FROM node:22-alpine AS build
FROM node:22-alpine AS runner
```

**Vulnerability:** Base images use tags (`node:22-alpine`) not digests (`node@sha256:...`). If the `22-alpine` tag is mutated (compromised registry, maintainer error), builds pull different images. No image verification.

**Exploitation Scenario:** Supply chain attack on Docker Hub / node image repository. Malicious code injected into base image.

**Impact:** Supply chain compromise affecting all deployments.

**Remediation:** Pin base images to digests: `FROM node@sha256:<digest> AS deps`. Use `docker pull node:22-alpine --platform=linux/amd64` then `docker inspect` to get digest. Update periodically with Dependabot/Renovate.

**Confirmation:** Directly confirmed. Standard supply chain hygiene issue.

---

### SEC-015 — LOW — `.env.example` Contains Weak Default `POSTGRES_PASSWORD=change_me`
**File:** `.env.example:4,6`  
**Lines:** 4, 6  
**Code Evidence:**
```
POSTGRES_PASSWORD=change_me
DATABASE_URL=postgresql://phonephotography:change_me@localhost:5433/phonephotography
```

**Vulnerability:** The example file uses a weak default password `change_me`. If a developer copies `.env.example` to `.env.local` without changing it, the local database uses a trivial password. Not a production issue (`.env.local` gitignored, production secrets unknown), but poor hygiene.

**Exploitation Scenario:** Developer runs local stack with default password; if port 5433 is exposed (docker-compose binds to `127.0.0.1` — good), local network attackers could connect.

**Impact:** Local development environment only. Docker Compose binds DB to `127.0.0.1` (not `0.0.0.0`), mitigating exposure.

**Remediation:** Use a strong random default in `.env.example` or leave empty with comment: `POSTGRES_PASSWORD= # generate with: openssl rand -base64 32`.

**Confirmation:** Directly confirmed.

---

## 5. Potential Security Risks Requiring Verification

These issues could not be confirmed as vulnerabilities from static analysis alone but warrant runtime verification or further investigation.

### POT-SEC-001 — Supabase Auth Production Configuration Unknown
**Area:** Authentication  
**Concern:** Local `supabase/config.toml` has `secure_password_change = false`, `enable_refresh_token_rotation = true`, `jwt_expiry = 3600`. Production Supabase project configuration is not in the repo. If production differs (e.g., longer JWT expiry, disabled refresh rotation, weaker password requirements), auth security posture degrades.  
**Verification Needed:** Compare production Supabase dashboard settings against local config. Confirm `secure_password_change = true`, `minimum_password_length >= 8`, `otp_expiry = 600`, refresh token rotation enabled.  
**Cross-ref:** Phase 1 Section 14.1 (Production Supabase project UNKNOWN).

### POT-SEC-002 — Google OAuth Client Secret Management
**Area:** Authentication  
**Concern:** `supabase/config.toml:427-428` uses `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` and `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`. These are not in `.env.example`. Production secrets management unknown.  
**Verification Needed:** Confirm Google OAuth credentials stored securely (not in repo, rotated periodically, restricted to authorized redirect URIs).  
**Cross-ref:** Phase 1 Section 14.1 (Secrets management UNKNOWN).

### POT-SEC-003 — Cloudflare R2 Bucket Permissions and CORS
**Area:** File Storage  
**Concern:** R2 bucket configuration (CORS, public access, lifecycle rules) not in repo. `R2_PUBLIC_URL` suggests public read access. If bucket allows public write or overly permissive CORS, attackers could upload malicious files or serve content from the bucket.  
**Verification Needed:** Audit R2 bucket policy: ensure only authenticated (signed) writes, public read only for `GET` on objects, no `PUT`/`DELETE` public. Confirm CORS allows only the app origin.  
**Cross-ref:** `src/lib/r2.ts` uses credentials with `PutObjectCommand`/`DeleteObjectCommand` — server-side only (good).

### POT-SEC-004 — Email OTP Delivery and Rate Limiting in Production
**Area:** Authentication  
**Concern:** Local Supabase uses test SMTP (port 54324). Production email provider unknown (SendPulse proposed in `docs/Phase1_Requirements.md:12` but not confirmed). If production uses a provider with poor deliverability or no rate limiting, OTP emails may fail or be abused.  
**Verification Needed:** Confirm production email provider configured, SPF/DKIM/DMARC set, rate limits aligned with `AUTH_OTP_EXPIRY_SECONDS` (600) and `AUTH_RESEND_COOLDOWN_SECONDS` (60).  
**Cross-ref:** `src/lib/auth-email.ts:11-12` defaults must match Supabase settings exactly.

### POT-SEC-005 — No Structured Logging / Error Monitoring (Observability Gap)
**Area:** Infrastructure  
**Concern:** Only `console.error`/`console.log` used (`src/lib/rate-limit.ts:57`, `src/app/api/photographer/uploads/route.ts:124`, `src/app/auth/callback/route.ts:32`). No Sentry, Datadog, or similar. Security incidents (auth failures, upload errors, rate limit hits) not alerted.  
**Verification Needed:** Deploy with error tracking (Sentry free tier) and structured logging (pino/winston). Alert on: repeated 401/403, rate limit 429 spikes, 5xx errors, trigger `P0001` errors.  
**Cross-ref:** `ARCH-006` (Phase 1), `BACKEND-019` (Phase 2 Backend).

### POT-SEC-006 — No Health Check Endpoint for Load Balancer/Monitoring
**Area:** Infrastructure  
**Concern:** No `/api/health` endpoint. Load balancers cannot detect unhealthy instances. Deployment issues (DB connection failure, R2 misconfig) not detected automatically.  
**Verification Needed:** Add health check endpoint verifying DB connectivity, Supabase Auth reachability, R2 credentials.  
**Cross-ref:** `POT-BACKEND-009` (Phase 2 Backend).

### POT-SEC-007 — Dependency Vulnerabilities (npm audit)
**Area:** Dependencies  
**Findings from `npm audit --audit-level=high`:**
- **CRITICAL:** `cross-spawn@7.0.0-7.1.0` — Command injection on Windows when spawning batch files. Used by dev tooling (not in production bundle).  
- **MODERATE:** `esbuild<=0.24.2` — Dev server request smuggling. Dev-only (Next.js uses Turbopack).  
- **MODERATE:** `minimatch@11.0.6-11.0.9` — Proto key bypass. Dev dependency (TypeScript ESLint).  
**Verification Needed:** Run `npm audit fix` for non-breaking updates. The `cross-spawn` fix is available. Dev-only vulnerabilities are lower risk but should be patched.

### POT-SEC-008 — Missing `Content-Security-Policy-Report-Only` for CSP Testing
**Area:** Web Security  
**Concern:** CSP not implemented (SEC-004). Before enforcing, should deploy in `Report-Only` mode to detect violations.  
**Verification Needed:** Implement CSP in `Report-Only` mode, monitor reports, then enforce.

---

## 6. Severity Summary

| Severity | Count | Finding IDs |
|----------|-------|-------------|
| Critical | 0 | — |
| High | 3 | SEC-001, SEC-002, SEC-003 |
| Medium | 7 | SEC-004, SEC-005, SEC-006, SEC-007, SEC-008, SEC-009, SEC-010 |
| Low | 5 | SEC-011, SEC-012, SEC-013, SEC-014, SEC-015 |
| **Total Confirmed** | **15** | |
| **Potential Risks** | **8** | POT-SEC-001 to POT-SEC-008 |

---

## 7. Findings Grouped by Application Area

### Authentication & Session (SEC-003, SEC-011, POT-SEC-001, POT-SEC-002, POT-SEC-004)
- `TRUSTED_PROXY_HOPS` default may allow IP spoofing (SEC-003)
- `secure_password_change = false` in local Supabase config (SEC-011)
- Production Supabase auth config unknown (POT-SEC-001)
- Google OAuth secret management unknown (POT-SEC-002)
- Production email/OTP delivery unknown (POT-SEC-004)

### Authorization & Access Control (SEC-001, SEC-002)
- In-memory rate limiting bypass under scaling (SEC-001)
- CSRF via Origin header only (SEC-002)

### API & Server Actions (SEC-008, SEC-009)
- DB trigger messages leaked to client (SEC-008)
- Probabilistic rate limit cleanup (SEC-009)
- No API versioning (SEC-010)

### Database Security (No confirmed findings — strong)
- RLS policies comprehensive
- Triggers prevent privilege escalation
- `SECURITY DEFINER` functions with pinned `search_path`
- Debug functions removed
- Excessive grants revoked
- Sensitive columns hidden from `anon`

### File Uploads & Image Processing (SEC-006, SEC-007)
- Admin upload lacks MIME check (SEC-006)
- R2 key validation only on deletion (SEC-007)
- R2 bucket config unknown (POT-SEC-003)

### Web Application Security (SEC-004, SEC-005)
- Missing CSP (SEC-004)
- Rich text allows arbitrary external links (SEC-005)
- Security headers otherwise good (HSTS, X-Frame-Options, etc.)
- Cookies via Supabase SSR (HttpOnly, Secure, SameSite=Lax)

### Secrets & Environment (SEC-013, SEC-014, SEC-015, POT-SEC-001, POT-SEC-002)
- `ALLOW_INDEXING` build-time only (SEC-013)
- Docker base images unpinned (SEC-014)
- Weak default password in `.env.example` (SEC-015)
- Production secrets unknown (POT-SEC-001, POT-SEC-002)

### Rate Limiting & Abuse Prevention (SEC-001, SEC-003, SEC-009)
- In-memory limit doesn't scale (SEC-001)
- IP extraction may be spoofable (SEC-003)
- Probabilistic cleanup (SEC-009)

### Dependencies & Infrastructure (POT-SEC-005, POT-SEC-006, POT-SEC-007, POT-SEC-008)
- No structured logging/monitoring (POT-SEC-005)
- No health check endpoint (POT-SEC-006)
- npm audit vulnerabilities (POT-SEC-007)
- No CSP report-only testing (POT-SEC-008)

### Privacy & Sensitive Data (No confirmed findings — good)
- Reviewer emails only via admin function
- Photographer `user_id` hidden from `anon`
- Reviewer `reviewer_user_id` hidden from `anon`
- Personal data in reviews protected by RLS

---

## 8. Existing Audit Finding Cross-References

| Phase 3 Security ID | Related Existing ID | Source Report | Notes |
|---------------------|---------------------|---------------|-------|
| SEC-001 | ARCH-001, BACKEND-010 | Phase 1 Arch, Phase 2 Backend | In-memory rate limiting |
| SEC-002 | BACKEND-020 | Phase 2 Backend | CSRF via Origin only |
| SEC-003 | POT-008, BACKEND-021 | Phase 1 Arch, Phase 2 Backend | TRUSTED_PROXY_HOPS |
| SEC-004 | — | New | Missing CSP |
| SEC-005 | — | New | Rich text external links |
| SEC-006 | — | New | Admin upload MIME check |
| SEC-007 | — | New | R2 key validation |
| SEC-008 | — | New | DB error messages to client |
| SEC-009 | BACKEND-013 | Phase 2 Backend | Probabilistic cleanup |
| SEC-010 | POT-007, BACKEND-023 | Phase 1 Arch, Phase 2 Backend | No API versioning |
| SEC-011 | — | New | secure_password_change=false |
| SEC-012 | — | New | Admin logout redirect (low) |
| SEC-013 | — | New | ALLOW_INDEXING build-time |
| SEC-014 | — | New | Docker unpinned base |
| SEC-015 | — | New | Weak .env.example default |
| POT-SEC-001 | Phase 1 Sec 14.1 | Phase 1 Discovery | Prod Supabase unknown |
| POT-SEC-002 | Phase 1 Sec 14.1 | Phase 1 Discovery | Google OAuth secrets |
| POT-SEC-003 | Phase 1 Sec 14.1 | Phase 1 Discovery | R2 bucket config |
| POT-SEC-004 | Phase 1 Sec 14.1 | Phase 1 Discovery | Prod email provider |
| POT-SEC-005 | ARCH-006, BACKEND-019 | Phase 1/2 | No logging/monitoring |
| POT-SEC-006 | POT-BACKEND-009 | Phase 2 Backend | No health check |
| POT-SEC-007 | — | New | npm audit vulns |
| POT-SEC-008 | — | New | CSP report-only |

---

## 9. Recommended Remediation Priorities

### P0 — Immediate (Do First)
1. **SEC-001** — Move authenticated-action rate limiting to shared Postgres or Redis. Critical for multi-instance deployments.
2. **SEC-002** — Implement double-submit CSRF token for upload endpoints. Stronger than Origin check.
3. **SEC-003** — Document and set correct `TRUSTED_PROXY_HOPS` for production. Use `cf-connecting-ip` if on Cloudflare.
4. **SEC-011** — Set `secure_password_change = true` in production Supabase config.

### P1 — High (This Sprint)
5. **SEC-004** — Add Content-Security-Policy header. Start with `Report-Only`, then enforce.
6. **SEC-008** — Sanitize DB error messages returned to client. Map trigger messages to generic user-facing text.
7. **SEC-009** — Replace probabilistic rate limit cleanup with scheduled job (pg_cron or Vercel Cron).
8. **SEC-006** — Add server-side MIME type validation on admin upload endpoint.
9. **SEC-007** — Validate generated R2 key against regex before `putImage()`.

### P2 — Medium (Next Sprint)
10. **SEC-005** — Review rich text external link policy. Consider domain allowlist or admin warnings.
11. **SEC-010** — Add API versioning (`/api/v1/`).
12. **SEC-013** — Add runtime guard for `X-Robots-Tag: noindex` on non-production.
13. **POT-SEC-005** — Add structured logging (pino) and error tracking (Sentry).
14. **POT-SEC-006** — Add `/api/health` endpoint.
15. **POT-SEC-007** — Run `npm audit fix` for cross-spawn and other vulnerabilities.

### P3 — Low (Backlog)
16. **SEC-012** — Redirect admin logout to `/login?portal=admin`.
17. **SEC-014** — Pin Docker base images to digests.
18. **SEC-015** — Use strong default in `.env.example`.
19. **POT-SEC-001/002/003/004** — Verify production configs (Supabase, Google OAuth, R2, Email).
20. **POT-SEC-008** — Deploy CSP in Report-Only mode before enforcement.

---

## 10. Areas That Could Not Be Verified

Due to audit scope (read-only, no production access), the following could not be verified:

| Area | Reason | Risk if Misconfigured |
|------|--------|----------------------|
| Production Supabase Auth config | Not in repo; local config only | Weaker password/OTP/session settings |
| Production Google OAuth credentials | Env vars only; not in repo | OAuth hijacking, unauthorized redirects |
| Cloudflare R2 bucket policy | Not in repo | Public write, overly permissive CORS |
| Production email provider & config | Not in repo (SendPulse proposed) | OTP delivery failures, email spoofing |
| Production environment variables | `.env.local` gitignored; prod unknown | Secrets exposure, misconfiguration |
| CDN/WAF configuration | Not in repo | Missing DDoS protection, rate limiting |
| TLS/SSL configuration | Docker/Next.js defaults only | Weak ciphers, missing HSTS preload |
| Backup/encryption at rest | Not in repo | Data exposure if storage compromised |
| CI/CD pipeline security | `.github/` not inspected in depth | Supply chain, secret leakage |
| Database encryption/SSL | Local Docker only; prod unknown | Data in transit/at rest exposure |

---

## 11. Final Security Assessment

### Overall Rating: **GOOD** (with conditions)

The PP.In codebase demonstrates **strong security fundamentals** with multiple defense-in-depth layers:
- ✅ Authentication: Supabase Auth SSR, roles in `app_metadata`, proper session handling
- ✅ Authorization: 5-layer enforcement (middleware, layout, actions, RLS, triggers)
- ✅ Database: Comprehensive RLS, privilege escalation triggers, secure helper functions
- ✅ File Uploads: Content-based validation, Sharp re-encoding, EXIF stripping, server-side keys
- ✅ Input Validation: Centralized validators, Drizzle parameterized queries (no SQLi)
- ✅ Security Headers: HSTS, X-Frame-Options, X-Content-Type-Options, Permissions-Policy
- ✅ Privacy: Sensitive columns hidden from public role, reviewer emails protected

### Critical Gaps Requiring Fix Before Production Launch:
1. **SEC-001** (Rate limiting scale) — Must fix if horizontal scaling planned
2. **SEC-002** (CSRF) — Should upgrade to token-based before handling sensitive uploads
3. **SEC-003** (Proxy hops) — Must configure correctly for production proxy chain
4. **SEC-011** (Password change) — Must enable `secure_password_change` in production Supabase
4. **SEC-004** (CSP) — Should implement for defense-in-depth against XSS

### Conditional Items (Verify in Production):
- All POT-SEC items (production configs, secrets, monitoring, R2, email)
- Dependency vulnerabilities (dev-only mostly, but patch `cross-spawn`)

### Recommendation:
**Approved for staged rollout** with the following conditions:
1. Fix P0 items before any multi-instance deployment
2. Verify all POT-SEC production configurations match or exceed local security settings
3. Implement CSP in Report-Only mode immediately, enforce after violation review
4. Add structured logging and error monitoring before public launch
5. Conduct penetration test focusing on auth flows, upload endpoints, and rich-text rendering

---

**Report Prepared By:** Security Audit (Phase 3)  
**Date:** 2026-12-07  
**Status:** Complete — 15 confirmed findings, 8 potential risks requiring verification  
**Next Phase:** Phase 4 (Database Audit) or Remediation Implementation