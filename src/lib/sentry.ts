import { scrub } from "@/lib/log";

/**
 * Settings shared by the server, edge and browser SDKs. Sentry is a third party, so this is separate from log
 * scrubbing: no user, cookies, headers, bodies or query strings leave the app, and remaining text is scrubbed.
 * No session replay or feedback widget: both capture what is on screen, including admin and photographer panels.
 */
function clean(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrub(value.replace(/(\/[^\s?#"']*)[?#][^\s"']*/g, "$1"));
  if (!value || typeof value !== "object" || depth > 12) return value;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, k === "sdkProcessingMetadata" ? v : /^(cookies?|authorization|query_string|password|token)$/i.test(k) ? "[redacted]" : clean(v, depth + 1)]));
}

export function scrubEvent<T extends object>(event: T): T {
  const e = { ...event } as T & { user?: unknown; request?: { method?: string; url?: string } };
  delete e.user;
  if (e.request) e.request = { method: e.request.method, url: e.request.url };
  return clean(e) as T;
}

/** Span attributes that carry a person, headers, a body or a query: dropped. Everything else goes through clean(). */
const SPAN_DROP = /^(user\.|enduser\.|client\.address|http\.(request|response)\.(header\.|body)|url\.query|http\.query|db\.query\.parameter)/;

/**
 * Spans are sent one by one (traceLifecycle "stream", the default): beforeSendTransaction is never called for them, so
 * this is what keeps URLs, query strings and user details out of traces. Same rules as scrubEvent.
 */
export function scrubSpan<T extends { name: string; attributes: Record<string, unknown> }>(span: T): T {
  const attributes = Object.fromEntries(Object.entries(span.attributes).filter(([key]) => !SPAN_DROP.test(key)));
  return { ...span, name: clean(span.name) as string, attributes: clean(attributes) as T["attributes"] };
}

export const sentryOptions = {
  dataCollection: {
    userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
    databaseQueryData: false, stackFrameVariables: false, queues: false,
  },
  beforeSend: <T extends object>(event: T) => scrubEvent(event),
  beforeSendSpan: scrubSpan,
  beforeBreadcrumb: <T extends object>(crumb: T) => clean(crumb) as T,
};
