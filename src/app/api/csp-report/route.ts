import { log, scrub } from "@/lib/log";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Collects Content-Security-Policy violation reports so the Report-Only policy can be checked in production.
 * Public and unauthenticated (browsers post these themselves): size-capped, rate-limited per instance, and only the
 * directive, the blocked origin and the page path are logged.
 */
const MAX = 8 * 1024;
const origin = (v: unknown) => (typeof v === "string" ? URL.parse(v)?.origin ?? scrub(v).slice(0, 40) : undefined); // "inline", "eval"

export async function POST(req: Request) {
  const done = new Response(null, { status: 204 });
  const length = Number(req.headers.get("content-length"));
  if (!(length > 0 && length <= MAX) || !rateLimit("csp-report", 30, 60_000).ok) return done;
  const report = (await req.text().then(JSON.parse).catch(() => null))?.["csp-report"];
  if (report) {
    log.warn("csp violation", {
      directive: scrub(String(report["effective-directive"] ?? report["violated-directive"] ?? "")).slice(0, 80),
      blocked: origin(report["blocked-uri"]),
      page: URL.parse(String(report["document-uri"]))?.pathname,
    });
  }
  return done;
}
