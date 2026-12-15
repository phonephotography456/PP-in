// Compact pagination window. Pure, no database.
//   node --experimental-strip-types scripts/test-pagination.mjs
import assert from "node:assert/strict";
import { pageWindow } from "../src/lib/page-window.ts";

const show = (page, pages) => pageWindow(page, pages).map((n) => n ?? "…").join(" ");
assert.equal(show(1, 2), "1 2");
assert.equal(show(1, 5), "1 2 … 5");
assert.equal(show(3, 5), "1 2 3 4 5");
assert.equal(show(4, 10), "1 2 3 4 5 … 10"); // a single omitted page is shown, not elided
assert.equal(show(500, 1500), "1 … 499 500 501 … 1500");
assert.equal(show(1500, 1500), "1 … 1499 1500");
for (let pages = 2; pages <= 60; pages++) for (let page = 1; page <= pages; page++) {
  const w = pageWindow(page, pages);
  const nums = w.filter((n) => n !== null);
  assert.ok(w.length <= 9 && nums.includes(page) && nums[0] === 1 && nums.at(-1) === pages, `${page}/${pages}`);
  assert.ok(nums.every((n, i) => !i || n > nums[i - 1]), `${page}/${pages} ordered`);
}
console.log("pagination window checks passed");
