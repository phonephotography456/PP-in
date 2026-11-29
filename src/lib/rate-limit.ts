import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import { db } from "@/db";

// In-memory fixed-window limiter, per instance. Used for per-user limits on authenticated actions (uploads, reviews),
// where the DB already caps what a user can create. The auth endpoints use sharedRateLimit below instead.
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  entry.count += 1;
  return entry.count <= limit
    ? { ok: true, retryAfter: 0 }
    : { ok: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
}

/**
 * Client IP for rate limiting. X-Forwarded-For is client-controlled unless a trusted proxy appends to it, so the
 * first entry is spoofable (a fresh fake IP per request would bypass every per-IP bucket). Count TRUSTED_PROXY_HOPS
 * proxies from the right instead (default 1: one reverse proxy/CDN in front). Set 0 when the app is exposed directly:
 * the header is then ignored.
 */
export function clientIp(req: Request) {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  if (!(hops > 0)) return "direct";
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = chain[chain.length - hops] || req.headers.get("x-real-ip") || "";
  return isIP(ip) ? ip : "unknown"; // never key a bucket on arbitrary header text
}

/**
 * Fixed-window limiter shared by every app instance (Postgres row per key, atomic upsert). Login/OTP brute force must
 * not get N times the budget when N instances run. Falls back to the in-memory limiter if the database is unreachable.
 */
async function sharedRateLimit(buckets: { key: string; limit: number }[], windowMs: number) {
  try {
    // All buckets of one attempt (per-IP and per-email) in a single statement: one database round trip, not one each.
    const rows = await db.execute<{ key: string; count: number; retry: number }>(sql`
      insert into app_private.rate_limits as r (key, count, reset_at)
      values ${sql.join(buckets.map((b) => sql`(${b.key}, 1, now() + make_interval(secs => ${windowMs / 1000}))`), sql`, `)}
      on conflict (key) do update set
        count = case when r.reset_at <= now() then 1 else r.count + 1 end,
        reset_at = case when r.reset_at <= now() then excluded.reset_at else r.reset_at end
      returning key, count, ceil(extract(epoch from reset_at - now()))::int as retry`);
    if (Math.random() < 0.01) await db.execute(sql`delete from app_private.rate_limits where reset_at < now()`);
    return buckets.map((b) => {
      const row = Array.from(rows).find((r) => r.key === b.key);
      return !row || row.count <= b.limit ? { ok: true, retryAfter: 0 } : { ok: false, retryAfter: Math.max(row.retry, 1) };
    });
  } catch (e) {
    console.error("shared rate limit unavailable, using in-memory", (e as Error).message);
    return buckets.map((b) => rateLimit(b.key, b.limit, windowMs));
  }
}

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Limits per action: [perIp, perEmail, windowMs]. */
export const LIMITS = {
  register: [10, 3, HOUR],
  verify: [20, 5, 15 * MIN],
  login: [20, 5, 15 * MIN],
  forgot: [10, 3, HOUR],
  resend: [10, 5, HOUR],
  reset: [20, 5, 15 * MIN],
} as const;

/** Returns a 429 Response when the IP or email bucket is exhausted, else null. */
export async function limited(req: Request, action: keyof typeof LIMITS, email: string) {
  const [ipMax, emailMax, win] = LIMITS[action];
  const checks = await sharedRateLimit([
    { key: `${action}:ip:${clientIp(req)}`, limit: ipMax },
    { key: `${action}:email:${email.toLowerCase()}`, limit: emailMax },
  ], win);
  const hit = checks.find((c) => !c.ok);
  if (!hit) return null;
  return Response.json(
    { error: "Too many attempts. Please try again later." },
    { status: 429, headers: { "Retry-After": String(hit.retryAfter) } },
  );
}
