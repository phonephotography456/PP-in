import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { contactLeads, packages, photographers } from "@/db/schema";
import { isUuid } from "@/lib/admin-data";
import { sameOrigin } from "@/lib/csrf";
import { log } from "@/lib/log";
import { clientIp, userLimit } from "@/lib/rate-limit";

const VISITOR_COOKIE = "pp_vid";
const CHANNELS = ["whatsapp", "call"] as const;
const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Records one Call / WhatsApp lead (sent with navigator.sendBeacon from the contact notice). Body: { slug, packageId?,
 * channel }. Counts only approved photographers and their own published packages; one lead per visitor, package and
 * channel per IST day (anonymous cookie, stored only as part of a hash). Always 204: the visitor never sees a failure.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req.headers)) return new Response(null, { status: 403 });
  try {
    const body = await req.json().catch(() => null) as { slug?: unknown; packageId?: unknown; channel?: unknown } | null;
    const slug = typeof body?.slug === "string" && body.slug.length <= 200 ? body.slug : null;
    const channel = CHANNELS.find((c) => c === body?.channel);
    const packageId = body?.packageId == null ? null : isUuid(body.packageId) ? (body.packageId as string) : undefined;
    if (!slug || !channel || packageId === undefined) return done();
    if (!(await userLimit(`lead:ip:${clientIp(req)}`, 120, 60 * 60_000)).ok) return done();

    const jar = await cookies();
    let visitor = jar.get(VISITOR_COOKIE)?.value;
    if (!visitor || !isUuid(visitor)) {
      visitor = crypto.randomUUID();
      jar.set(VISITOR_COOKIE, visitor, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 24 * 3600 });
    }

    const [p] = await db.select({ id: photographers.id }).from(photographers)
      .where(and(eq(photographers.slug, slug), eq(photographers.status, "approved"))).limit(1);
    if (!p) return done();
    let pkg: { serviceId: string; level: "basic" | "standard" | "premium" } | undefined;
    if (packageId) {
      [pkg] = await db.select({ serviceId: packages.serviceId, level: packages.level }).from(packages)
        .where(and(eq(packages.id, packageId), eq(packages.photographerId, p.id), eq(packages.status, "published"))).limit(1);
      if (!pkg) return done();
    }

    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const dedupKey = createHash("sha256").update(`${p.id}|${packageId ?? "-"}|${channel}|${visitor}|${day}`).digest("hex");
    await db.insert(contactLeads)
      .values({ photographerId: p.id, packageId, serviceId: pkg?.serviceId ?? null, level: pkg?.level ?? null, channel, dedupKey })
      .onConflictDoNothing({ target: contactLeads.dedupKey });
  } catch (e) {
    log.error("contact lead not recorded", e);
  }
  return done();
}
