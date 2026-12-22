// Pure checks for lib/query-variant.ts and lib/page-offset.ts: the variant rules must reproduce what
// readFilters / isFiltered / listingMetadata decided from searchParams before the metadata moved to /q-variant.
// Run: node scripts/test-variants.mjs   (Node 22.18+ imports the .ts files directly)
import assert from "node:assert/strict";
import { CLEAN, decodeVariant, encodeVariant, filteredFor, parsePage, queryMask, variantOf } from "../src/lib/query-variant.ts";
import { MAX_OFFSET, pageOffset } from "../src/lib/page-offset.ts";
import { RESERVED } from "./variants-reserved.mjs";

// ---- the pre-change behaviour, copied verbatim ----
const one = (v) => (Array.isArray(v) ? v[0] : v) || undefined;
const legacyPage = (sp) => Math.max(1, Math.floor(Number(one(sp.page))) || 1);
const legacyFilters = (sp) => ({ service: one(sp.service), state: one(sp.state), city: one(sp.city), phone: one(sp.phone), price: one(sp.price), level: one(sp.level), q: one(sp.q), sort: one(sp.sort) === "price" ? "price" : undefined });
const isFiltered = (f) => Object.entries(f).some(([k, v]) => k !== "page" && !!v);
const legacy = {
  home: (sp) => isFiltered(legacyFilters(sp)),
  landing: (sp) => isFiltered(legacyFilters(sp)),
  service: (sp) => isFiltered({ ...legacyFilters(sp), service: undefined }),
  combo: (sp) => isFiltered({ ...legacyFilters(sp), service: undefined, state: undefined, city: undefined }),
  location: (sp) => !!(one(sp.category) || one(sp.phone) || one(sp.price)),
};

// ---- an input grid: every key x awkward values (the URLSearchParams view and the Next.js object view must agree) ----
const keys = ["service", "state", "city", "phone", "price", "level", "q", "sort", "category", "utm_source", "page"];
const values = [undefined, "", "x", "price", "PRICE", "low", "0"];
const pages = [undefined, "", "abc", "-5", "0", "1", "1.9", "2", "7abc", " 7 ", "0x10", "2e3", "99999", "1e21", "1e309", "Infinity", "-Infinity", "9007199254740993", "100000000000000000000"];
let n = 0;
const toUrl = (sp) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(sp)) for (const x of [].concat(v)) if (x !== undefined) u.append(k, x); return u; };
function check(sp) {
  const u = toUrl(sp);
  const mask = queryMask((k) => u.get(k));
  for (const kind of Object.keys(legacy)) assert.equal(filteredFor(kind, mask), legacy[kind](sp), `${kind} ${JSON.stringify(sp)}`);
  assert.equal(parsePage(u.get("page")), legacyPage(sp), `page ${JSON.stringify(sp.page)}`);
  n++;
}
for (const k of keys.filter((k) => k !== "page")) for (const v of values) check({ [k]: v });
for (const p of pages) check({ page: p });
for (const p of pages) for (const k of ["sort", "category", "phone", "service"]) check({ page: p, [k]: "price" });
check({ page: ["2", "99999"] }); check({ page: ["", "3"] }); check({ sort: ["price", "x"] }); check({ sort: ["x", "price"] }); check({ category: ["", "pro"] });
check({ utm_source: "x", fbclid: "y", page: "2" });

// ---- encode / decode round-trip: the page is written exactly as it prints ----
for (const page of [1, 2, 3, 2000, 2001, 1e21, 1.5e21, 9007199254740992, 1e20, Infinity]) for (const mask of [0, 1, 8, 31]) {
  const v = encodeVariant({ page, mask });
  assert.deepEqual(decodeVariant(v), { page, mask }, v);
  assert.equal(`${decodeVariant(v).page}`, `${page}`, "title/canonical text must match what ${page} printed before");
}
assert.equal(encodeVariant({ page: 1e21, mask: 0 }), "1e21.0"); assert.equal(encodeVariant({ page: 1.5e21, mask: 8 }), "1.5e21.8");
for (const bad of ["_", "", "abc.0", "2", "2.", ".0", "2.0.0", "-1.0", "NaN.0", "2.100", "Infinity", "2e.0", "1e+21.0", "1 e21.0"]) assert.equal(decodeVariant(bad), null, `reject ${bad}`);

// ---- which URLs become variants ----
const V = (path, q = "") => variantOf(path, new URLSearchParams(q), RESERVED);
assert.equal(V("/"), null); assert.equal(V("/", "page=2"), null, "home has no pagination");
assert.deepEqual(V("/", "service=x"), { page: 1, mask: 1 }); assert.equal(V("/", "utm_source=x"), null);
assert.equal(V("/blog"), null); assert.deepEqual(V("/blog", "page=2"), { page: 2, mask: 0 }); assert.deepEqual(V("/blog", "page=2&sort=price&service=x"), { page: 2, mask: 0 }, "blog ignores filters");
assert.equal(V("/blog", "page=1"), null); assert.equal(V("/blog", "page=abc"), null); assert.equal(V("/blog", "page=-3"), null);
assert.deepEqual(V("/phone-photographers", "page=Infinity"), { page: Infinity, mask: 0 });
assert.equal(V("/phone-photographers", "category=pro"), null, "hub ignores filters");
assert.deepEqual(V("/phone-photographers/karnataka", "category=pro"), { page: 1, mask: 16 }); assert.equal(V("/phone-photographers/karnataka", "sort=price"), null, "location page ignores sort");
assert.deepEqual(V("/phone-photographers/karnataka/bangalore", "sort=price&page=2"), { page: 2, mask: 8 });
assert.deepEqual(V("/phone-photographers/karnataka/bangalore", "category=pro"), { page: 1, mask: 16 });
assert.deepEqual(V("/phone-photographers/karnataka/bangalore/wedding", "sort=price&category=pro"), { page: 1, mask: 8 }, "combo counts O, not G");
assert.equal(V("/phone-photographers/p/some-slug", "page=2"), null, "profiles are not variants");
assert.equal(V("/phone-photographers/p/some-slug/wedding", "page=2"), null);
assert.deepEqual(V("/services/baby", "state=karnataka"), { page: 1, mask: 2 }); assert.equal(V("/services/baby", "service=x"), null, "a service page ignores its own key");
assert.equal(V("/services"), null); assert.equal(V("/services", "page=2"), null); assert.equal(V("/about-us", "page=2"), null); assert.equal(V("/search", "page=2"), null);
assert.deepEqual(V("/my-landing", "page=3&q=x"), { page: 3, mask: 8 }); assert.equal(V("/robots.txt", "page=2"), null);
assert.equal(V("/a/b/c/d/e", "page=2"), null);

// ---- offset guard ----
assert.equal(pageOffset(1, 12), 0); assert.equal(pageOffset(2, 12), 12); assert.equal(pageOffset(0, 12), 0); assert.equal(pageOffset(-5, 12), 0);
assert.equal(pageOffset(2000, 12), 23988);
for (const p of [1e20, 1e21, 9007199254740992, Infinity]) assert.equal(pageOffset(p, 12), MAX_OFFSET, `${p}`);
assert.ok(Number.isSafeInteger(pageOffset(Infinity, 12)) && MAX_OFFSET < 2 ** 31 - 1);
assert.deepEqual(CLEAN, { page: 1, mask: 0 });
console.log(`ok: ${n} legacy-equivalence inputs, round-trips, route rules and offset guard`);
