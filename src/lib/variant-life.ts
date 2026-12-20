import { cacheLife } from "next/cache";

/**
 * Called by every /q-variant route. A page lives as long as its shortest cached read, so this caps a variant's lifetime
 * at CACHE_LIFE.variant (revalidate 5 min, expire 15 min): a one-off ?page=99999 document disappears quickly, and
 * invalidation by tag still refreshes real ones at once. expire must stay >= 5 min: a shorter one makes Next.js render
 * the route per request instead of prerendering it.
 */
export async function capVariantLife() {
  "use cache";
  cacheLife("variant");
  return true;
}
