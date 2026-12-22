/**
 * Query variants of public listing URLs, shared by the Proxy, the variant routes and the listing metadata.
 *
 * Metadata that reads `searchParams` is streamed into <body> (Next.js Cache Components), where Google ignores a
 * canonical link. So the clean routes take their metadata from params only, and the Proxy rewrites a URL that needs
 * different metadata to /q-variant/<page>.<mask>/<same path> (the query string is kept for the page body).
 * `page` is written exactly as the page parses it, so titles and canonicals read `?page=${page}` as before.
 * Pure and import-free (scripts/test-variants.mjs imports it directly).
 */

/** Filter keys that make a URL a duplicate view, as bits. The rules per route type are in `filteredFor`. */
export const S = 1; // service
export const T = 2; // state
export const C = 4; // city
export const O = 8; // phone, price, level, q, sort=price
export const G = 16; // category (location pages)
export const P = 32; // phone, price (location pages: the sidebar filters)

export type Variant = { page: number; mask: number };
export const CLEAN: Variant = { page: 1, mask: 0 };

/** What readFilters has always done: the first value counts; anything unusable is page 1. */
export const parsePage = (raw: string | null | undefined) => Math.max(1, Math.floor(Number(raw || undefined)) || 1);

/** Which filter keys carry a value (first value only, empty = absent; only sort=price counts as a sort). */
export function queryMask(get: (key: string) => string | null | undefined): number {
  const has = (k: string) => !!get(k);
  return (
    (has("service") ? S : 0) | (has("state") ? T : 0) | (has("city") ? C : 0) | (has("category") ? G : 0) | (has("phone") || has("price") ? P : 0) |
    (has("phone") || has("price") || has("level") || has("q") || get("sort") === "price" ? O : 0)
  );
}

/** Route types, by what their metadata treats as a filter. */
export type Kind = "home" | "landing" | "service" | "location" | "combo";
const COUNTS: Record<Kind, number> = {
  home: S | T | C | O, // isFiltered(filters)
  landing: S | T | C | O, // isFiltered(filters)
  service: T | C | O, // /services/<s>: everything but its own service
  location: G | P, // /phone-photographers/<state>[/<city>]: ?category=, ?phone=, ?price=
  combo: O, // location + service pages: everything but service, state and city
};
export const filteredFor = (kind: Kind, mask: number) => (mask & COUNTS[kind]) !== 0;

/**
 * Path segment of a variant URL: "<page>.<mask>", page as String(number), also "Infinity" and, from 1e21 up, "1e21": the "+" of
 * "1e+21" is dropped because a "+" in a path can be read as a space. Number() reads it back to the same value, and `${page}`
 * prints "1e+21" again, so titles and canonicals read as they always did.
 */
export const encodeVariant = ({ page, mask }: Variant) => `${String(page).replace("e+", "e")}.${mask}`;
// String(page) without the "+": digits, or from 1e21 up "1e21" / "1.5e21", or "Infinity" (a fraction never appears without an exponent).
const VARIANT = /^(Infinity|\d+|\d+(?:\.\d+)?e\d+)\.(\d{1,2})$/;
export function decodeVariant(v: string): Variant | null {
  const m = VARIANT.exec(v);
  if (!m) return null;
  const page = Math.max(1, Number(m[1]));
  return { page, mask: Number(m[2]) };
}

/**
 * The variant a public URL needs, or null when the clean route already has the right metadata.
 * Only bits that route type looks at are kept, so irrelevant query strings do not create variants.
 * `reserved` = slugs that are app routes, not landing pages (lib/resolve.ts RESERVED_SLUGS).
 */
export function variantOf(pathname: string, params: URLSearchParams, reserved: ReadonlySet<string>): Variant | null {
  const seg = pathname.split("/").filter(Boolean);
  const [root, a] = seg;
  let keep = 0;
  let paged = true;
  if (seg.length === 0) { keep = COUNTS.home; paged = false; }
  else if (root === "blog" && seg.length === 1) keep = 0;
  else if (root === "services" && seg.length === 2) keep = COUNTS.service;
  else if (root === "phone-photographers" && seg.length === 1) keep = 0;
  else if (root === "phone-photographers" && a !== "p" && seg.length === 2) keep = G | P;
  else if (root === "phone-photographers" && a !== "p" && seg.length === 3) keep = O | G | P; // city or service: told apart by the page
  else if (root === "phone-photographers" && a !== "p" && seg.length === 4) keep = O;
  else if (seg.length === 1 && !reserved.has(root) && !root.includes(".")) keep = COUNTS.landing;
  else return null;
  const page = paged ? parsePage(params.get("page")) : 1;
  const mask = queryMask((k) => params.get(k)) & keep;
  return page === 1 && mask === 0 ? null : { page, mask };
}
