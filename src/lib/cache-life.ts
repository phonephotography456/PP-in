/**
 * Data-cache lifetimes of the public pages, in seconds. `revalidate` = how long a cached read is served before it is
 * refreshed in the background; `expire` = when it is dropped; `stale` = how long the browser may reuse it. These are
 * the target lifetimes per page type; a page lives as long as its shortest read, and targeted invalidation
 * (lib/invalidate.ts) refreshes it sooner when its data changes. Import-free: next.config.ts and lib/public.ts share it.
 */
export const CACHE_LIFE = {
  public: { stale: 300, revalidate: 3600, expire: 86400 },
  home: { stale: 300, revalidate: 1800, expire: 86400 },
  state: { stale: 300, revalidate: 3600, expire: 86400 },
  city: { stale: 300, revalidate: 1500, expire: 86400 },
  profile: { stale: 300, revalidate: 1200, expire: 86400 },
  service: { stale: 300, revalidate: 1800, expire: 86400 },
  blog: { stale: 300, revalidate: 86400, expire: 172800 },
  // /q-variant pages (lib/variant-life.ts): ?page=N and filtered URLs. Short, so one-off URLs do not pile up.
  variant: { stale: 300, revalidate: 300, expire: 900 },
} as const;
export type CacheLifeName = keyof typeof CACHE_LIFE;
