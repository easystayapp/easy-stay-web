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
 * Every entry also has a fallback lifetime (`revalidate`), in case an invalidation is lost: five
 * minutes for the lists of listings and for a listing itself, an hour for an owner, ratings and
 * the catalog. On its own that lifetime is not a limit on age: where nothing waits for the read (an
 * API route), Next hands back an entry past its lifetime as it is, however old, and reads again
 * in the background, so the first visitor after a quiet night would still get last night's copy.
 * The lists of listings and a listing itself ask for `neverStale`, which makes the lifetime a limit. Anything that
 * depends on the time (expiry, "verified until") is worked out after the cached read, never inside it.
 *
 * Off with the in-memory backend, in tests and scripts (no Next request), and with CACHE=off.
 */
import { revalidateTag, unstable_cache } from "next/cache";

/**
 * A city's name as a cache tag can carry it: lower case, anything but a-z and 0-9 as "-". Worked
 * out from the name alone, so the Cloud Function gets the same from a listing's stored `city`
 * (functions/src/tags.ts has the same function; the tests compare them). Empty for a name with
 * no such character in it.
 */
export function cityTagSlug(city: unknown): string {
  if (typeof city !== "string") return "";
  return city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}

export const TAGS = {
  /**
   * Every cached list of live listings, of one city or of all: expiring it empties them all. For
   * what changes every list (a city renamed) and for a Cloud Function older than the city tags.
   */
  listings: "listings",
  /** The lists read for every city at once: expired with any listing that is, or was, live. */
  listingsAnywhere: "listings:any",
  /**
   * The lists of one city (home, search, featured, suggestions, top owners, its landing pages),
   * by the city as a listing stores it or as the site shows it: a list carries the tag of each
   * spelling. A name no tag can carry gets `listings`, which is wider but never wrong.
   */
  listingsIn: (city: unknown) => {
    const slug = cityTagSlug(city);
    return slug ? `listings:city:${slug}` : "listings";
  },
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
export const TAG_PATTERN = /^(?:listings|listings:any|listings:city:[a-z0-9-]{1,64}|catalog|safety|(?:listing|owner|ratings):[A-Za-z0-9_-]{1,128})$/;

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

/** The data cache quietly skips an entry over 2 MiB, measured as it writes it (see `storedSize`). */
export const NEXT_ENTRY_LIMIT = 2 * 1024 * 1024;
/** What we store at most, measured the same way: 15% clear of that, as Next's own wrapping may grow. */
export const MAX_ENTRY_CHARS = Math.floor(NEXT_ENTRY_LIMIT * 0.85);

/**
 * The size Next checks before storing what `unstable_cache` returned: not the packed text, but
 * the entry it builds around it, as JSON (`cacheNewResult` in next/dist/server/web/spec-extension/
 * unstable-cache.js, checked in incremental-cache `set`). The packed text is JSON already and is
 * turned into JSON twice more on the way, so each quote in it ends up as four characters: a list
 * of listings grows by a fifth or more. Measuring the packed text alone let entries through that
 * Next then dropped without a word, and every request read Firestore again.
 */
function storedSize(packed: string): number {
  return JSON.stringify({ kind: "FETCH", data: { headers: {}, body: JSON.stringify(packed), status: 200, url: "" }, revalidate: 31536000 }).length;
}

class TooBig extends Error {
  constructor(
    readonly json: string,
    readonly size: number,
  ) {
    super("cache entry too big");
  }
}

export interface CachedRead<T> {
  /** Part of the cache key: what is read (bump the version when the stored shape changes). */
  key: string[];
  tags: string[];
  /** Fallback lifetime in seconds, in case an invalidation never arrives. */
  revalidate: number;
  /**
   * Never return a copy older than `revalidate`: one that is gets read again first (sharing the
   * read Next has just started to refresh it). Without this, Next's old copy is returned once.
   * Changes what is stored: give the key a new version when turning it on or off.
   */
  neverStale?: boolean;
  /** Told when a result was too big to store (it is still returned). `chars`: its size as Next would store it. */
  onTooBig?: (value: T, chars: number) => void;
}

/** Misses being read right now, so callers that miss at once (layout and page) share one read. */
const inflight = new Map<string, Promise<string>>();

/** A `neverStale` entry is stored with the time it was read in front: `{ms}\n{json}`. */
const stamp = (json: string) => `${Date.now()}\n${json}`;
function unstamp(stored: string): { at: number; json: string } {
  const cut = stored.indexOf("\n");
  const at = cut > 0 ? Number(stored.slice(0, cut)) : NaN;
  // Not stamped (an entry of another shape under the same key): treated as too old to trust.
  return Number.isFinite(at) ? { at, json: stored.slice(cut + 1) } : { at: 0, json: stored };
}

/**
 * `load()`, through the shared cache. A result too big to store is returned without being
 * stored, so this fails only where `load()` would.
 */
export async function cachedRead<T>(opts: CachedRead<T>, load: () => Promise<T>): Promise<T> {
  if (!cacheEnabled()) return load();
  const id = opts.key.join("/");
  const fresh = () => load().then(pack).then(opts.neverStale ? stamp : (json) => json);
  /** The value in what was stored. */
  const open = (stored: string) => unpack<T>(opts.neverStale ? unstamp(stored).json : stored);
  const read = unstable_cache(
    async () => {
      // Every caller still goes through unstable_cache, which tags the page being rendered.
      let json = inflight.get(id);
      if (!json) {
        debug("miss", id);
        json = fresh().finally(() => inflight.delete(id));
        inflight.set(id, json);
      }
      const value = await json;
      // Only a text that could reach the limit is measured (a character grows to four at most).
      const size = value.length * 4 > MAX_ENTRY_CHARS - 256 ? storedSize(value) : 0;
      if (size > MAX_ENTRY_CHARS) throw new TooBig(value, size);
      return value;
    },
    opts.key,
    { tags: opts.tags, revalidate: opts.revalidate },
  );
  try {
    const stored = await read();
    if (opts.neverStale && Date.now() - unstamp(stored).at > opts.revalidate * 1000) {
      // Next handed back a copy past its lifetime and started reading again: wait for that read
      // (or make one, when it is already over) instead of returning the old copy.
      debug("too old", id);
      return open(await (inflight.get(id) ?? fresh()));
    }
    return open(stored);
  } catch (err) {
    if (!(err instanceof TooBig)) throw err;
    const value = open(err.json);
    console.warn(`[cache] ${id} would be stored as ${err.size} chars (${err.json.length} of text), too big to cache`);
    opts.onTooBig?.(value, err.size);
    return value;
  }
}

/** For unit tests. */
export const _internal = { pack, unpack, storedSize };
