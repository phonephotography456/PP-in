import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { log } from "@/lib/log";

/**
 * Readiness: 200 when the app can reach its database, else 503. Public, so the answer carries no detail; the reason
 * goes to the log. Auth and R2 are not called: an outage there must not take every instance out of service.
 */
let pending: Promise<unknown> | undefined; // concurrent probes share one query, so they cannot fill the pool

async function databaseUp() {
  pending ??= db.execute(sql`select 1`).finally(() => { pending = undefined; });
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([pending, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("database check timed out")), 3000); })]);
    return true;
  } catch (e) {
    log.error("health check failed", e);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  await connection(); // request time, never prerendered
  const ok = await databaseUp();
  return Response.json({ status: ok ? "ok" : "unavailable" }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
