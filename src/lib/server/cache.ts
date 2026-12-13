/**
 * Shared cache for public reads, kept in step with Firestore.
 *
 * Reads go through Next's data cache (`unstable_cache`), which every server instance shares and
 * which outlives deploys. Each entry carries tags; when the data behind a tag changes, the tag is
 * expired and the next request reads Firestore again. Two things expire tags:
 *
 *   - this server, right after its own writes (see ./repositories/cache-tags.ts), and
 *   - the `cacheSync` Cloud Function (functions/src), for every write from anywhere, the Android
 *     app and the Worker included. It calls POST /api/cache/invalidate.
 *
 * Every entry also has a fallback lifetime, in case an invalidation is lost. Anything that depends
 * on the time (expiry, "verified until") is worked out after the cached read, never inside it.
 *
 * Off with the in-memory backend, in tests and scripts (no Next request), and with CACHE=off.
 */
import { revalidateTag, unstable_cache } from "next/cache";

export const TAGS = {
  /** The live listings behind home, search, featured, suggestions, top owners and landing pages. */
  listings: "listings",
  /** One listing's page: the listing, its safety facts. */
  listing: (id: string) => `listing:${id}`,
  /** An owner as shown on their listings: name, join date, their other listings. */
  owner: (uid: string) => `owner:${uid}`,
  /** One listing's public ratings. */
  ratings: (id: string) => `ratings:${id}`,
  /** Cities, home sections, welcome cards, greetings. */
  catalog: "catalog",
  /** Every listing's safety facts (badges on cards, the Women-First filter). */
  safety: "safety",
} as const;

/** Every tag the invalidation endpoint accepts. Ids are Firestore ids (no "/"). */
export const TAG_PATTERN = /^(?:listings|catalog|safety|(?:listing|owner|ratings):[A-Za-z0-9_-]{1,128})$/;

export const isCacheTag = (t: unknown): t is string => typeof t === "string" && TAG_PATTERN.test(t);

export function cacheEnabled(): boolean {
  return process.env.CACHE !== "off" && process.env.DATA_BACKEND !== "memory" && !!process.env.NEXT_RUNTIME;
}

const debug = (...args: unknown[]) => process.env.CACHE_DEBUG === "1" && console.info("[cache]", ...args);

/**
 * Expires `tags` at once: the next read of anything tagged with one of them goes to Firestore
 * (no stale copy is served meanwhile). Never throws: outside a route handler or server action
 * Next refuses, and the Cloud Function catches the write a moment later anyway.
 */
export function expireTags(tags: Iterable<string>): void {
  if (!cacheEnabled()) return;
  for (const tag of new Set(tags)) {
    try {
      revalidateTag(tag, { expire: 0 });
      debug("expired", tag);
    } catch (err) {
      console.warn(`[cache] could not expire ${tag}:`, err instanceof Error ? err.message : err);
    }
  }
}

/* ------------------------------------------------------------------ reads */

/** The data cache stores JSON; dates are kept as `{ $date: ms }` and come back as Dates. */
function pack(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, key, v) {
    const raw = this[key];
    return raw instanceof Date ? { $date: raw.getTime() } : v;
  });
}

function unpack<T>(json: string): T {
  return JSON.parse(json, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && typeof v.$date === "number" ? new Date(v.$date) : v,
  ) as T;
}

/** The data cache skips entries over 2 MB; stay clear of that. */
export const MAX_ENTRY_CHARS = 1_900_000;

class TooBig extends Error {
  constructor(readonly json: string) {
    super("cache entry too big");
  }
}

export interface CachedRead<T> {
  /** Part of the cache key: what is read (bump the version when the stored shape changes). */
  key: string[];
  tags: string[];
  /** Fallback lifetime in seconds, in case an invalidation never arrives. */
  revalidate: number;
  /** Told when a result was too big to store (it is still returned). */
  onTooBig?: (value: T, chars: number) => void;
}

/** Misses being read right now, so callers that miss at once (layout and page) share one read. */
const inflight = new Map<string, Promise<string>>();

/**
 * `load()`, through the shared cache. A result too big to store is returned without being
 * stored, so this fails only where `load()` would.
 */
export async function cachedRead<T>(opts: CachedRead<T>, load: () => Promise<T>): Promise<T> {
  if (!cacheEnabled()) return load();
  const id = opts.key.join("/");
  const read = unstable_cache(
    async () => {
      // Every caller still goes through unstable_cache, which tags the page being rendered.
      let json = inflight.get(id);
      if (!json) {
        debug("miss", id);
        json = load().then(pack).finally(() => inflight.delete(id));
        inflight.set(id, json);
      }
      const value = await json;
      if (value.length > MAX_ENTRY_CHARS) throw new TooBig(value);
      return value;
    },
    opts.key,
    { tags: opts.tags, revalidate: opts.revalidate },
  );
  try {
    return unpack<T>(await read());
  } catch (err) {
    if (!(err instanceof TooBig)) throw err;
    const value = unpack<T>(err.json);
    console.warn(`[cache] ${id} is ${err.json.length} chars, too big to cache`);
    opts.onTooBig?.(value, err.json.length);
    return value;
  }
}

/** For unit tests. */
export const _internal = { pack, unpack };
