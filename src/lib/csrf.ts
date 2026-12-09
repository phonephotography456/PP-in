/**
 * CSRF check for state-changing route handlers (Server Actions have Next's own Origin check). Browsers set Origin and
 * Sec-Fetch-Site themselves and a page cannot forge either, so a request must name this host and, when the browser
 * says where it came from, be same-origin (a sibling subdomain is "same-site" and is refused). No Origin: refused.
 * Deployment requirement: the reverse proxy must pass the public Host header through unchanged.
 */
export function sameOrigin(headers: Headers) {
  const origin = headers.get("origin");
  const host = origin ? URL.parse(origin)?.host : undefined;
  const site = headers.get("sec-fetch-site");
  return !!host && host === headers.get("host") && (!site || site === "same-origin");
}
