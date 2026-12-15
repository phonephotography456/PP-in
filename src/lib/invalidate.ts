import "server-only";
import { revalidateTag, updateTag } from "next/cache";
import { after } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { cities, packages, photographers, services, states } from "@/db/schema";
import { db } from "@/db";
import type { Invalidation, PhotographerFootprint } from "@/lib/cache-tags";
import { log } from "@/lib/log";
import { SITE_URL } from "@/lib/site";

/** Reads the slugs that decide where a photographer appears. Works with a transaction or the plain connection. */
export async function footprintOf(q: Pick<typeof db, "select" | "selectDistinct">, where: { id: string } | { slug: string }): Promise<PhotographerFootprint | null> {
  const [p] = await q
    .select({ id: photographers.id, slug: photographers.slug, state: states.slug, city: cities.slug })
    .from(photographers)
    .leftJoin(states, eq(states.id, photographers.stateId))
    .leftJoin(cities, eq(cities.id, photographers.cityId))
    .where("id" in where ? eq(photographers.id, where.id) : eq(photographers.slug, where.slug))
    .limit(1);
  if (!p) return null;
  const svc = await q
    .selectDistinct({ slug: services.slug })
    .from(packages)
    .innerJoin(services, eq(services.id, packages.serviceId))
    .where(and(eq(packages.photographerId, p.id)));
  return { slug: p.slug, state: p.state, city: p.city, services: svc.map((s) => s.slug) };
}

/** Purges Cloudflare's copy of these URLs (or everything). Does nothing unless CLOUDFLARE_ZONE_ID and CLOUDFLARE_API_TOKEN are set. Never throws. */
async function purgeEdge(target: { everything: true } | { paths: string[] }) {
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!zone || !token) return;
  const bodies = "everything" in target
    ? [{ purge_everything: true }]
    : Array.from({ length: Math.ceil(target.paths.length / 30) }, (_, i) => ({ files: target.paths.slice(i * 30, i * 30 + 30).map((p) => `${SITE_URL}${p}`) })); // API limit: 30 URLs per call
  for (const body of bodies) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zone)}/purge_cache`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) log.warn("cloudflare purge failed", { status: res.status });
    } catch (e) {
      log.error("cloudflare purge failed", e);
    }
  }
}

/** Longer than the database job takes (30 s tick + 30 s interval), which retries what the app could not. */
const RANK_RETRY_MS = 65_000;
/** Each wait is at most the 30 s interval, so after three a run has covered this request's write. */
const RANK_WAITS = 3;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Recomputes the package ranks if a committed write queued it (migrations 0058, 0059). Returns 0 when nothing is queued
 * any more, else the seconds until the next run may start. Null if it failed; the database job then does it.
 */
async function processRank() {
  try {
    const [row] = await db.execute<{ wait: number }>(sql`select public.process_package_rank() as wait`);
    return Number(row?.wait ?? 0);
  } catch (e) {
    log.error("rank processing failed", e);
    return null;
  }
}

/**
 * Applies a committed write: expires the Next cache tags, then schedules the Cloudflare purge with after() (tags
 * first, so a request that follows the purge renders fresh data). "action" = inside a Server Action (read-your-own-writes);
 * "route" = inside a route handler. Must run inside a request (after() needs one). Never throws: the data is already saved.
 */
export async function flush(inv: Invalidation, mode: "action" | "route") {
  const { everything, tags, paths } = inv.effective;
  try {
    for (const tag of tags) {
      if (mode === "action") updateTag(tag);
      else revalidateTag(tag, { expire: 0 });
    }
  } catch (e) {
    log.error("cache tag invalidation failed", e);
  }
  // After the response, so the user never waits: recompute ranks, then purge Cloudflare. A page rendered between the
  // expiry above and the recompute (ours, or a later or the database job's run) holds the old order, so the tags are
  // expired again once the ranks are current.
  after(async () => {
    const refresh = async () => {
      for (const tag of tags) revalidateTag(tag, { expire: 0 });
      if (everything) await purgeEdge({ everything: true });
      else if (paths.length) await purgeEdge({ paths });
    };
    let wait = await processRank();
    await refresh();
    if (wait === 0) return;
    for (let n = 0; wait !== null && wait > 0 && n < RANK_WAITS; n++) {
      await sleep(wait * 1000);
      wait = await processRank();
    }
    if (wait === null) await sleep(RANK_RETRY_MS);
    await refresh();
  });
}
