/**
 * A small in-process cache with a hard expiry, for reads that many requests repeat within
 * seconds (the candidate listings behind home, featured, search and the landing pages).
 *
 * Why not Next's cache: `use cache` needs `cacheComponents`, which changes rendering for the
 * whole app; `unstable_cache` needs no flag but hands back an entry of any age while it
 * refreshes in the background (a blocked listing could reappear after a quiet hour), stores
 * JSON (dates come back as strings, and anything over 2 MB is skipped) and only runs inside a
 * Next request. Here a value older than `ttlMs` is never returned, so staleness has a fixed
 * upper bound. The cache lives per server instance; across instances and cold starts the
 * CDN's `s-maxage` on the public routes does the sharing (see `publicRoute` in ../http.ts).
 */
export interface TtlCache<T> {
  /** The cached value for `key` if it is younger than the TTL, else `load()` (shared by concurrent callers). */
  get(key: string, load: () => Promise<T>): Promise<T>;
  clear(): void;
}

export function ttlCache<T>(ttlMs: number, now: () => number = Date.now): TtlCache<T> {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key, load) {
      const at = now();
      const hit = entries.get(key);
      if (hit && at - hit.at < ttlMs) return hit.value;
      // Expired entries of other keys go too, so the map only ever holds what is fresh.
      for (const [k, e] of entries) if (at - e.at >= ttlMs) entries.delete(k);
      const value = load();
      const entry = { at, value };
      entries.set(key, entry);
      // A failed read is not remembered: the next caller tries again.
      value.catch(() => entries.get(key) === entry && entries.delete(key));
      return value;
    },
    clear() {
      entries.clear();
    },
  };
}
