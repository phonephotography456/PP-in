# PP.In: Phase 3 Security Implementation Report

Date: 2026-12-08. Source: `PP_IN_PHASE_3_SECURITY_AUDIT.md`. Nothing was committed or pushed. No migration or schema file was changed. Phase 4 was not started.

## 1. Executive summary

| Outcome | Count | Findings |
|---|---|---|
| Fixed in this phase | 5 | SEC-002, 003, 006, 007, 009 |
| Partly fixed, needs production verification | 1 | SEC-004 |
| Already fixed before this phase (verified) | 1 | SEC-001 |
| Not a security defect, no change | 5 | SEC-005, 008, 010, 012, 015 |
| Deferred to production configuration or an owner decision | 3 | SEC-011, 013, 014 |

**Build blocker, not caused by this phase.** `src/app/llms.txt/route.ts` appeared in the working tree during the session (file time 2026-12-08 12:36). It exports `dynamic = "force-dynamic"`, which `cacheComponents` rejects, so `npm run build` currently fails. I did not edit it. All build-based tests after that time ran on a copy of the project without that folder.

**Deployment action required.** `TRUSTED_PROXY_HOPS` now defaults to 0. Set it before going live (see section 10).

## 2. Confirmed findings

| ID | Status | Evidence and decision |
|---|---|---|
| SEC-001 | Already fixed, verified | `userLimit()` backs the photographer upload, admin upload and review limits. The bucket is a row in `app_private.rate_limits`; a test shows a second process consumes the same budget. If the database is unreachable it falls back to the per-instance limiter. |
| SEC-002 | Fixed | See below. |
| SEC-003 | Fixed in code, needs deployment setting | Default is now 0 (no forwarded header trusted). The `X-Real-IP` fallback is removed because a client can set it. |
| SEC-004 | Partly fixed | Enforced: `object-src`, `base-uri`, `form-action`, `frame-ancestors`. Full policy ships as Report-Only. See below. |
| SEC-005 | Not a defect | Links are authored by admins, limited by `safeHref` to http, https, mailto, tel and local paths. `RichText.tsx` adds `rel="noopener noreferrer"` to external links. A domain allowlist is a product decision. |
| SEC-006 | Fixed | `processImage()` checks the JPEG, PNG or WebP file signature before libvips reads the bytes. This covers both upload routes. A MIME header check was not added because the client controls it. |
| SEC-007 | Fixed | `putImage()` and `deleteKey()` refuse any key that does not match the app's key pattern. The upload route lowercases `targetId`; an uppercase UUID previously produced a key that cleanup never recognised. |
| SEC-008 | Not a defect | Only `P0001` messages pass through. In the migrations these are product messages written for users (for example, a missing package banner). Triggers that set `42501` are mapped to a generic message. Hiding the rest would remove guidance users need. |
| SEC-009 | Fixed | The 1% random cleanup is replaced by a sweep at most every 5 minutes per instance, on the first limited request after the interval. A failed sweep no longer discards the shared limit result. With no traffic, no sweep runs, and the table does not grow either. |
| SEC-010 | Not a security defect | The only API client is this web app, deployed together with the API. |
| SEC-011 | Deferred | Production setting in the Supabase dashboard. `supabase/config.toml` was not changed, because changing it would not alter production. |
| SEC-012 | Not a defect | `/login` is the admin login page. |
| SEC-013 | Production setting | The default already sends `noindex`. Set `ALLOW_INDEXING=true` only on the production launch build. |
| SEC-014 | Deferred | Needs the hosting decision (Docker may not be used) and an owner for digest updates. |
| SEC-015 | No change | `change_me` is a placeholder in an example file, and Compose binds the database to 127.0.0.1. |

### SEC-002: CSRF

Authentication is by Supabase cookies. Mutations are Server Actions and route handlers.

- Server Actions keep Next.js's built-in Origin check.
- All `POST` requests to `/api/auth/*` are now checked in `src/proxy.ts`. Before this change they had no check.
- Both upload routes call the same helper, `src/lib/csrf.ts`.
- Rule: `Origin` must be present and match `Host`; if the browser sends `Sec-Fetch-Site`, it must be `same-origin`.

**No CSRF token was added, which departs from the audit's recommendation.** A web page cannot forge `Origin` or `Sec-Fetch-Site`. A token does not protect against same-origin XSS, the main case the audit gave, and a double-submit cookie can be overwritten by a sibling subdomain. If you want tokens anyway, that is a separate change.

A new route handler outside `/api/auth` that changes state must call `sameOrigin()` itself.

Dependency: the reverse proxy must pass the public `Host` header through unchanged. If it rewrites `Host`, login and uploads return 403.

### SEC-004: CSP

- Nonces are not usable: the Next.js guide in `node_modules` states they are incompatible with Partial Prerendering, which this app uses.
- Next.js streams inline scripts, so `script-src` includes `'unsafe-inline'`. The full policy therefore limits script origins but does not stop injected inline script. `'unsafe-eval'` appears only in development.
- A headless Chrome scan of 20 page loads (public, login, admin including both editors, photographer setup) reported 0 violations.
- Not exercised by the scan: YouTube embeds, R2 images, Google avatars, Google sign-in, the tags configured inside the GTM container in real use, and editor interaction such as pasting and uploading.
- No report collection endpoint exists, so Report-Only violations show only in the browser console.

The policy is **not** verified for production.

## 3. Potential risks

| ID | Type | Status and required check |
|---|---|---|
| POT-SEC-001 Supabase Auth settings | Production configuration | Not verified. Check `secure_password_change`, minimum password length 8, OTP expiry 600 s, refresh token rotation, JWT expiry, auth rate limits. |
| POT-SEC-002 Google OAuth | External provider | Not verified. Check authorised redirect URIs, where the secret is stored, and rotation. |
| POT-SEC-003 R2 permissions and CORS | External provider | Not verified. Public access should be read-only, the API token scoped to this bucket, CORS not needed for server-side writes. Use a separate bucket for development and production. |
| POT-SEC-004 Email provider | External provider | Not verified. Check SMTP configuration in Supabase, SPF, DKIM, DMARC and send limits. |
| POT-SEC-005 Logging and monitoring | Infrastructure decision | Deferred. Needs hosting and a monitoring service. |
| POT-SEC-006 Health check | Infrastructure decision | Deferred. Its depth and exposure depend on the load balancer. |
| POT-SEC-007 Dependencies | Local, not applied | `npm audit --omit=dev`: 0 vulnerabilities. Full `npm audit`: 6 in development packages (1 critical `cross-spawn`, 4 moderate, 1 low). `npm audit fix` was not run, to keep the lockfile out of this phase. It is worth running separately; the `esbuild` item needs `--force`. |
| POT-SEC-008 CSP Report-Only | Code change | Report-Only policy shipped. Monitoring it in production is still open. |

## 4. Files changed in this phase

Other modified files in the working tree come from earlier phases or other work.

| File | Change |
|---|---|
| `src/lib/csrf.ts` (new) | `sameOrigin()` |
| `src/proxy.ts` | CSRF check for `/api/auth/*`, matcher entry |
| `src/app/api/photographer/uploads/route.ts` | Shared CSRF helper, safer orphan cleanup, lowercase target ID |
| `src/app/api/admin/uploads/route.ts` | Shared CSRF helper |
| `src/lib/r2.ts` | Key guard on write and delete |
| `src/lib/image.ts` | File signature check |
| `src/lib/rate-limit.ts` | Proxy hop default 0, no `X-Real-IP`, timed sweep |
| `next.config.ts` | CSP headers |
| `.env.example` | `TRUSTED_PROXY_HOPS=0` with warning |
| `scripts/test-security.mjs` (new), `scripts/r2-stub.cjs` (new) | Security tests and a test-only R2 stub |
| `scripts/test-auth.mjs`, `test-forms.mjs`, `test-public.mjs`, `test-reviews-browser.mjs`, `test-cms-browser.mjs`, `test-uploads.mjs` | Send `Origin` on login, as a browser does; `test-auth.mjs` also accepts `MAIL_URL` |

## 5. Tests added

`scripts/test-security.mjs`, 50 checks: CSRF accept and reject cases (unit and HTTP), client IP extraction, image signatures, R2 key guard, RLS transaction setup, shared rate limit and sweep, CSP headers, and upload cleanup (success, rejected target, failure at `COMMIT`). The header comment lists the environment variables for each section. The database and upload sections must only run against a disposable database.

## 6. Test results

Environment: a separate local Supabase stack (`ppsec`, ports 553xx), removed afterwards. Port 54322 belongs to the Impetus stack and was not used, although `.env.local` currently points at it. R2 was replaced by a stub with fake credentials. No production system was contacted for data or writes.

| Command | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | 0 errors, 25 warnings |
| `npm test` | Exit 0, 135 PASS, 0 FAIL (needs one admin user in a fresh database) |
| `npm run build` | **Fails** in the working tree on `src/app/llms.txt/route.ts`; passes on a copy without it |
| `SECURITY_DB=1 node scripts/test-security.mjs` with app and stub | 50 passed, 0 failed |
| `test-admin.mjs` / `test-photographer.mjs` / `test-reviews.mjs` | Pass (12 / 46 / 36) |
| `test-cms.mjs` | 53 pass, 1 fail: "reserved slugs cover every top-level route: auth" |
| `test-auth.mjs` (temporary copy passing `portal` to forgot-password) | 44 pass, 2 fail |
| `test-public.mjs` | 113 pass, 2 fail |
| `test-seo.mjs` | 193 pass, 8 fail |
| `test-forms.mjs` | 2 pass, 2 fail, then stops |
| `test-cms-browser.mjs`, `test-reviews-browser.mjs` | Not run to completion: they need seed data, and `seed:dev` fails on `packages_offer_price_min` |
| `test-uploads.mjs` | Not run: it requires a real R2 bucket |

About the failures:

- `test-public`, `test-seo` and `test-forms` give identical counts and failure names with the original `proxy.ts` and `next.config.ts` restored. The comparison did not revert the other files of this phase.
- The two `test-auth` failures expect the same answer for known and unknown emails. The current routes, unchanged here, intentionally answer differently. Unmodified, the script also stops at the forgot-password step.
- The `test-cms` reserved-slug failure concerns code this phase did not change.
- Admin upload success was not exercised over HTTP; only its CSRF check and the shared functions were.

## 7. BACKEND-NEW-004 review

**Conclusion: safe. Kept as is.**

`set_config('role', x, true)` sets the same parameter as `SET LOCAL ROLE x`, with the same membership check and transaction scope. Tests show:

- The session state from `withUser` is identical to the old two-statement version (role, claims, `auth.uid()`).
- `withAnon` runs as `anon`, with no identity, read only.
- Role and claims do not survive the transaction, including after a thrown error.
- A hostile user ID stays a bound parameter inside the JSON claims and cannot change the role.
- A non-UUID identity fails closed.

Neither version validates the user ID; both rely on callers passing the ID from `getUser()`. The role names are constants. Existing RLS tests (`npm test`) pass.

## 8. BACKEND-NEW-001 orphan-file risk

Two related problems were worse than the orphan: the route could delete a file that a committed row referenced, if the reply to `COMMIT` was lost or if cache revalidation threw after the commit. Both are fixed: the file is deleted only when a failure happens before the commit is attempted.

Remaining: a process crash or failed commit can leave an unreferenced file. `scripts/r2-orphans.mjs` already removes such files (dry run by default, 24-hour grace period). Scheduling it needs a hosting decision.

## 9. Deferred items

| Item | Dependency |
|---|---|
| SEC-011 | Supabase production dashboard |
| SEC-014 | Hosting decision |
| POT-SEC-005, 006 | Hosting and monitoring service |
| Scheduled orphan cleanup | Scheduler on the chosen host |
| PERF-030 proxy slug validation | Approval of a shared cache; behaviour unchanged |
| BACKEND-NEW-005 cache invalidation | A tested design; unchanged |
| Enforcing the full CSP | Production Report-Only observation |

## 10. Production checks still required

1. Set `TRUSTED_PROXY_HOPS` to the real number of trusted proxies, and make sure the app cannot be reached around them. At 0, all visitors share one per-IP bucket (for example 10 registrations per hour for the whole site).
2. Confirm the proxy preserves `Host`, then test login and an upload.
3. Build with the production `R2_PUBLIC_URL`; the CSP is fixed at build time.
4. Browse the production site with the console open and clear CSP reports before enforcing.
5. Complete POT-SEC-001 to 004 and SEC-011.
6. Set `ALLOW_INDEXING=true` only at launch.

## 11. Remaining risks and launch blockers

Blockers:

1. The build fails on `src/app/llms.txt/route.ts`.
2. `TRUSTED_PROXY_HOPS` is unset.
3. Production auth, OAuth, R2 and email settings are unverified.

Risks:

- Inline script is not blocked by CSP.
- Observed outside the audit, not changed: register, forgot-password and resend reveal whether an email has an account (appears intentional); the photographer password-change action has no app-level rate limit; per-IP limits treat each IPv6 address separately.

## 12. Verified versus unverified

**Verified locally:** SEC-001, 002, 003 (extraction logic), 006, 007, 009, the CSP headers, BACKEND-NEW-004, upload cleanup behaviour.

**Not verified in production:** everything in section 10, including the proxy topology, CSP compatibility with live integrations, and real R2 behaviour.

## 13. Final review (corrections)

Dated 2026-12-08. Sections 1 to 12 are left as written. Where they say the build fails, this section supersedes them. No finding was reclassified. Nothing was committed or pushed.

### 13.1 Build failure

**Provenance.** `src/app/llms.txt/route.ts` is untracked, has no Git history, and was created at 12:36:06 on 2026-12-08 under the local Windows account, during the first Phase 3 session. Phase 3 did not create it, and Next.js does not generate such a file. Which tool or person wrote it cannot be determined from this evidence.

**Consumers.** No code references it. It follows the `llms.txt` convention and is meant for external AI crawlers.

**Root cause.** `export const dynamic = "force-dynamic"` is rejected when `cacheComponents` is enabled.

**Fix.** The route needs no request-time rendering: its body uses only `SITE_NAME` and `SITE_URL`, and `SITE_URL` comes from a `NEXT_PUBLIC_` variable fixed at build. The declaration was removed and the comment corrected. Per the Next.js guide, such a `GET` handler is prerendered. One related line: `"llms"` was added to `RESERVED_SLUGS` in `src/lib/resolve.ts`, so the new route does not add a failure to `test-cms.mjs`.

**Verification.** Fresh build passes and lists `○ /llms.txt`. It answers 200, `text/plain; charset=utf-8`, with the original `Cache-Control`. The main pages it names, `sitemap.xml` and `robots.txt` answer 200; the placeholder profile, service and city URLs were not checked. Changing `NEXT_PUBLIC_SITE_URL` needs a rebuild, as for the rest of the site.

### 13.2 SEC-002: CSRF

**Conclusion: sufficient. No code change, no token.**

| Entry point | Protection |
|---|---|
| `POST /api/auth/*` (8 routes) | `sameOrigin()` in `proxy.ts`, all methods except GET, HEAD, OPTIONS |
| Both upload routes | `sameOrigin()` in the handler |
| Server Actions (3 files) | Next.js Origin check |
| `GET /api/auth/google`, `GET /auth/callback` | OAuth with a PKCE cookie |

- Missing `Origin` is refused by `sameOrigin()`. Missing Fetch Metadata is not a bypass, because `Origin` is still required.
- Non-browser clients are refused unless they send a matching `Origin`. They carry no victim cookies, so this is not a CSRF boundary; authentication and rate limits apply to them.
- New tests: trailing slash, double slash, encoded and upper-case paths, query string, `x-middleware-subrequest`, `x-forwarded-host`, `PUT`/`PATCH`/`DELETE`, and Server Actions with a foreign or `null` Origin. All pass.

Two limits:

1. Next.js **allows** a Server Action request with no `Origin` header and logs a warning. Current browsers send `Origin` on POST, and the Supabase session cookie defaults to `SameSite=Lax`, so a cross-site POST would carry no session. This relies on browser behaviour and was not changed.
2. The Google sign-in start is a GET that another site can link to. If the victim then chooses an account at Google, the normal sign-in runs, including the conversion of an unused Google-only customer account to photographer when the link names that portal. It needs the victim's action and was not changed.

### 13.3 SEC-003: trusted proxy

**Conclusion: correct in code; production setting is a launch dependency.**

`proxy.ts` does not read forwarded addresses; only `clientIp()` in `rate-limit.ts` does. Unset, empty, 0, negative or non-numeric values trust nothing. Fractional or infinite values put everyone in one bucket. The configured hop selects the entry counted from the right. Tests cover these cases.

A hop count **higher** than the real number is unsafe, because the client can then choose the selected entry. This is now stated in `README.md` and `.env.example`, together with the `Host` requirement. The production topology is unknown, so no value was set.

### 13.4 BACKEND-NEW-004

**Conclusion: safe, unchanged.** The earlier evidence in section 7 holds. Added tests through the real helpers: a pending profile is hidden from `anon` and from another user and visible to its owner, and 30 concurrent transactions each keep their own identity. Both pass.

### 13.5 BACKEND-NEW-001

**Conclusion: a failed database operation does not delete a referenced new upload.** The file is deleted only if the failure occurs before the commit is attempted, and the key is dropped from cleanup after a successful commit. Tests cover success, a rejected target and a failure at `COMMIT`. The failure after commit (cache revalidation) was checked by reading the code, not by a test.

A crash or failed commit can still leave an orphan. Scheduled cleanup with `scripts/r2-orphans.mjs` stays deferred until hosting is chosen.

### 13.6 Secret handling

- The cause was an ad hoc redaction filter in a diagnostic command, not application code. No application or script log that prints a secret was found by a text search.
- `.env.local` is ignored by Git, and `.dockerignore` excludes `.env*`.
- `README.md` now says to list variable names only.
- The exposed SendPulse SMTP password **still needs rotation by the owner**; rotation has not been confirmed. The printed output may persist in local session transcripts and in any session memory tool that records tool output.

### 13.7 Final test results

Disposable local Supabase on port 55322, stubbed R2. The run was stopped on request before the last three suites finished.

| Command | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npm run lint` | Exit 0, 0 errors, 25 warnings |
| `npm test` | 135 pass, 0 fail |
| `npm run build` (fresh) | Pass |
| `test-security.mjs`, all sections | 70 pass, 0 fail |
| `test-admin` / `test-photographer` / `test-reviews` | Pass (12 / 46 / 36) |
| `test-cms.mjs` | 53 pass, 1 fail (`auth` reserved slug, failing before) |
| `test-auth.mjs`, unmodified | 2 fail, then stops at forgot-password (failing before) |
| `test-public`, `test-seo`, `test-forms` | **Not completed in this run.** Previous run: 113/2, 193/8, 2/2, before the `llms.txt`, reserved-slug and test changes |
| `test-cms-browser`, `test-reviews-browser`, `test-uploads` | Not run |

### 13.8 Files changed by these corrections

`src/app/llms.txt/route.ts`, `src/lib/resolve.ts`, `scripts/test-security.mjs`, `README.md`, `.env.example`, this report.

### 13.9 Launch requirements and readiness

1. Rotate the SendPulse SMTP password.
2. Set `TRUSTED_PROXY_HOPS` for the real topology and confirm `Host` is preserved.
3. Verify Supabase Auth settings (including `secure_password_change`), Google OAuth, R2 permissions and email.
4. Observe the Report-Only CSP in production before enforcing it.
5. Set up monitoring, a health check and orphan cleanup once hosting is chosen.

**Readiness: Phase 3 code is ready for review and the build passes. It is not ready for production launch until items 1 to 3 are done.**
