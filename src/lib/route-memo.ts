/**
 * Per-instance memo for the Proxy's "does this page exist" lookups. Pure and import-free (scripts/test-cache.mjs).
 * A page published on another instance, or by the app's own server bundle, cannot reach this memory, so a negative
 * answer is kept only briefly: a new page is reachable within MISSING_MS.
 */
export const FOUND_MS = 60_000;
export const MISSING_MS = 10_000;
const MAX = 1000;

export function routeMemo(enabled: boolean, now: () => number = Date.now) {
  const memo = new Map<string, { value: unknown; at: number }>();
  return async function memoised<T>(key: string, load: () => Promise<T>, found: (value: T) => boolean): Promise<T> {
    const hit = memo.get(key);
    if (hit && now() - hit.at < (found(hit.value as T) ? FOUND_MS : MISSING_MS)) return hit.value as T;
    const at = now(); // age counts from before the read: a write committing during it must not extend the lifetime
    const value = await load();
    if (enabled) {
      if (memo.size >= MAX) memo.clear();
      memo.set(key, { value, at });
    }
    return value;
  };
}
