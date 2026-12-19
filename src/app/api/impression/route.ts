import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { photographerImpressions, photographers } from "@/db/schema";
import { sameOrigin } from "@/lib/csrf";
import { log } from "@/lib/log";
import { clientIp, userLimit } from "@/lib/rate-limit";
import { visitorId } from "@/lib/visitor";

const KINDS = ["listing", "profile"] as const;
const MAX_SLUGS = 40;
const BOT = /bot|crawl|spider|slurp|headless|preview|lighthouse/i;
const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Records photographer impressions (sent with navigator.sendBeacon): `listing` = card seen in a listing, `profile` =
 * profile page opened. Body: { kind, slugs[] }. Counts only approved photographers; one impression per visitor,
 * photographer and kind per IST day (anonymous cookie, stored only as part of a hash). Always 204.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req.headers)) return new Response(null, { status: 403 });
  try {
    if (BOT.test(req.headers.get("user-agent") ?? "")) return done();
    const body = await req.json().catch(() => null) as { kind?: unknown; slugs?: unknown } | null;
    const kind = KINDS.find((k) => k === body?.kind);
    const slugs = Array.isArray(body?.slugs)
      ? [...new Set(body.slugs.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 200))].slice(0, MAX_SLUGS)
      : [];
    if (!kind || slugs.length === 0) return done();
    if (!(await userLimit(`impression:ip:${clientIp(req)}`, 600, 60 * 60_000)).ok) return done();

    const visitor = await visitorId();
    const found = await db.select({ id: photographers.id }).from(photographers)
      .where(and(inArray(photographers.slug, slugs), eq(photographers.status, "approved")));
    if (found.length === 0) return done();

    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    await db.insert(photographerImpressions)
      .values(found.map((p) => ({ photographerId: p.id, kind, dedupKey: createHash("sha256").update(`${p.id}|${kind}|${visitor}|${day}`).digest("hex") })))
      .onConflictDoNothing({ target: photographerImpressions.dedupKey });
  } catch (e) {
    log.error("impression not recorded", e);
  }
  return done();
}
