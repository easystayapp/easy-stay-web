/**
 * Expires cache tags right after this server's own writes, so the person who made a change sees
 * it on their next page. The `cacheSync` Cloud Function expires the same tags for every write
 * (this server's included) about a second later; this only closes that gap. Writes that no
 * cached read depends on (views, saved, contacts, enquiries, …) pass straight through.
 *
 * Keep the tags here and in functions/src/tags.ts the same: both say which lists a listing is on.
 */
import type { Property } from "@/lib/domain/types";
import { cacheEnabled, expireTags, TAGS } from "../cache";
import { COLLECTIONS, STATUS } from "./firestore/schema";
import { PATHS, type DocStore, type Repositories } from "./types";

/* ------------------------------------------------- the lists a listing is on */

/**
 * The cached lists of live listings are kept per city (see ./firestore/candidates.ts), so a
 * change to a listing expires the lists of the city it is in, and of the city it left, not every
 * city's. That needs the listing as it was and as it is: a write's wrapper reads it for that.
 */

/** A state that could not be read. Nothing is known about the listing, so every list is expired. */
const UNREAD = Symbol("unread");
type State<T> = T | null | typeof UNREAD;

const tryRead = <T,>(read: Promise<T | null>): Promise<State<T>> => read.catch(() => UNREAD);

/**
 * `tagged` while the cache is on, `plain` while it is off (CACHE=off, scripts, the in-memory
 * backend): with nothing to expire, a write doesn't read the listing for its tags either.
 */
const whenCached =
  <A extends unknown[], R>(plain: (...args: A) => R, tagged: (...args: A) => R) =>
  (...args: A): R =>
    cacheEnabled() ? tagged(...args) : plain(...args);

/**
 * Tags of the lists a change touches, from the listing before and after it (null: no listing).
 * None when it is live in neither: only live listings are ever on a list.
 */
function tagsOfLists<T>(states: State<T>[], live: (s: T) => boolean, city: (s: T) => unknown): string[] {
  if (states.includes(UNREAD)) return [TAGS.listings];
  const known = states.filter((s): s is T => s !== null && s !== UNREAD);
  if (!known.some(live)) return [];
  return [...new Set([TAGS.listingsAnywhere, ...known.map((s) => TAGS.listingsIn(city(s)))])];
}

type Listed = Pick<Property, "status" | "location">;
const listTags = (...states: State<Listed>[]) => tagsOfLists(states, (p) => p.status === "active", (p) => p.location.city);

/** A listing as Firestore stores it (the generic `docs()` and `batch()` stores read and write that). */
type RawListing = Record<string, unknown>;
const RAW_LIVE = STATUS.out("active");
const rawListTags = (...states: State<RawListing>[]) => tagsOfLists(states, (d) => d.status === RAW_LIVE, (d) => d.city);

/* ------------------------------------------------------------ generic writes */

/**
 * Tags of a cached read that a write to `path/id` changes, for writes through the generic
 * `docs()` and `batch()` stores (admin tools write users, safety facts and reviews that way).
 * A listing written that way also changes its city's lists: `taggedListings` and `batch` below
 * add those, as they need the listing itself. A listing's owner tag needs the owner id, which
 * these writes don't carry: the Cloud Function expires it. Nothing moderation depends on is
 * behind that tag (only the owner's stats).
 */
function tagsForDoc(path: string, id: string): string[] {
  switch (path) {
    case PATHS.safety:
      return [TAGS.listing(id), TAGS.safety];
    case COLLECTIONS.properties:
      return [TAGS.listing(id)];
    case COLLECTIONS.users:
      return [TAGS.owner(id)];
    case COLLECTIONS.reviews: {
      // Review ids are `r_{propertyId}_{userId}`; neither id contains "_".
      const m = /^r_([^_]+)_[^_]+$/.exec(id);
      return m ? [TAGS.ratings(m[1])] : [];
    }
    default:
      return [];
  }
}

async function then<T>(write: Promise<T>, tags: (result: T) => string[]): Promise<T> {
  const result = await write;
  expireTags(tags(result));
  return result;
}

const TAGGED_PATHS = new Set<string>([PATHS.safety, COLLECTIONS.users, COLLECTIONS.reviews]);

/** The `properties` collection through `docs()`: each write expires the listing's page and its city's lists. */
function taggedListings<T extends { id: string }>(store: DocStore<T>): DocStore<T> {
  const stored = (id: string) => tryRead<RawListing>(store.get(id));
  const expire = (id: string, ...states: State<RawListing>[]) => expireTags([...rawListTags(...states), TAGS.listing(id)]);
  return {
    ...store,
    set: async (id, data) => {
      const before = await stored(id);
      await store.set(id, data);
      expire(id, before, data);
    },
    create: async (id, data) => {
      const made = await store.create(id, data);
      // Already there: nothing was written.
      if (made) expire(id, data);
      return made;
    },
    merge: async (id, patch) => {
      const before = await stored(id);
      await store.merge(id, patch);
      expire(id, before, before === UNREAD ? UNREAD : { ...before, ...patch });
    },
    delete: async (id) => {
      const before = await stored(id);
      await store.delete(id);
      expire(id, before);
    },
    update: async (id, fn) => {
      let states: State<RawListing>[] = [UNREAD];
      const result = await store.update(id, (current) => {
        const out = fn(current);
        states = [current, out.next === undefined ? current : out.next];
        return out;
      });
      expire(id, ...states);
      return result;
    },
  };
}

function taggedDocs<T extends { id: string }>(store: DocStore<T>, path: string): DocStore<T> {
  if (path === COLLECTIONS.properties) return cacheEnabled() ? taggedListings(store) : store;
  if (!TAGGED_PATHS.has(path)) return store;
  const tags = (id: string) => () => tagsForDoc(path, id);
  return {
    ...store,
    set: (id, data) => then(store.set(id, data), tags(id)),
    create: (id, data) => then(store.create(id, data), tags(id)),
    merge: (id, patch) => then(store.merge(id, patch), tags(id)),
    delete: (id) => then(store.delete(id), tags(id)),
    update: (id, fn) => then(store.update(id, fn), tags(id)),
  };
}

export function withCacheTags(r: Repositories): Repositories {
  const { content, users, properties, ratings } = r;
  // An owner's other listings feed the owner block on each of their pages (tag `owner:{uid}`);
  // for updates and deletes the Cloud Function expires it, as only it sees the owner id.

  /** A listing's page and the lists of the city it is in now: for a write that can't move it or take it offline. */
  const listing = async (id: string) => [...listTags(await tryRead(properties.getPublic(id))), TAGS.listing(id)];

  return {
    ...r,
    docs: <T extends { id: string }>(path: string) => taggedDocs(r.docs<T>(path), path),
    batch: whenCached(r.batch, async (ops) => {
      // The listings a batch writes, as they are before it: for the cities whose lists it changes.
      const ids = [...new Set(ops.filter((o) => o.path === COLLECTIONS.properties).map((o) => o.id))];
      const before: Map<string, RawListing> | typeof UNREAD = ids.length
        ? await r
            .docs<{ id: string } & RawListing>(COLLECTIONS.properties)
            .getMany(ids)
            .then((docs) => new Map(docs.map((d) => [d.id, d] as const)), () => UNREAD)
        : new Map();
      await r.batch(ops);
      expireTags(
        ops.flatMap((o) => {
          const tags = tagsForDoc(o.path, o.id);
          if (o.path !== COLLECTIONS.properties) return tags;
          const was: State<RawListing> = before === UNREAD ? UNREAD : (before.get(o.id) ?? null);
          const now: State<RawListing> = o.op === "delete" ? null : o.op === "set" ? o.data : was === UNREAD ? UNREAD : { ...was, ...o.data };
          return [...rawListTags(was, now), ...tags];
        }),
      );
    }),
    content: {
      ...content,
      // City labels are also written into every listing read: every city's lists go.
      upsertCity: (city) => then(content.upsertCity(city), () => [TAGS.catalog, TAGS.listings]),
      deleteCity: (id) => then(content.deleteCity(id), () => [TAGS.catalog, TAGS.listings]),
      putDoc: (key, value) => then(content.putDoc(key, value), () => [TAGS.catalog]),
    },
    users: {
      ...users,
      update: (id, patch) => then(users.update(id, patch), () => [TAGS.owner(id)]),
      saveOwnerRequest: (id, data) => then(users.saveOwnerRequest(id, data), () => [TAGS.owner(id)]),
    },
    properties: {
      ...properties,
      create: (data) => then(properties.create(data), (p) => [...listTags(p), TAGS.listing(p.id), TAGS.owner(p.ownerId)]),
      update: whenCached(properties.update, async (id, patch) => {
        const before = await tryRead(properties.getPublic(id));
        await properties.update(id, patch);
        const after = before === UNREAD || !before ? before : { ...before, ...patch };
        expireTags([...listTags(before, after), TAGS.listing(id)]);
      }),
      delete: whenCached(properties.delete, async (id) => {
        const before = await tryRead(properties.getPublic(id));
        await properties.delete(id);
        expireTags([...listTags(before), TAGS.listing(id)]);
      }),
      linkUnit: whenCached(properties.linkUnit, async (id, unitId, beds) => {
        await properties.linkUnit(id, unitId, beds);
        expireTags(await listing(id));
      }),
      setSlug: whenCached(properties.setSlug, async (id, slug) => {
        await properties.setSlug(id, slug);
        expireTags(await listing(id));
      }),
      transferOwner: whenCached(properties.transferOwner, async (from, to) => {
        const ids = await properties.transferOwner(from, to);
        // Cards carry the owner, so the lists of each city one of the live listings is in change.
        const theirs: State<Listed>[] = await properties.listByOwner(to).catch(() => [UNREAD]);
        const lists = new Set(theirs.flatMap((p) => listTags(p)));
        expireTags([...lists, TAGS.owner(from), TAGS.owner(to), ...ids.map((id) => TAGS.listing(id))]);
        return ids;
      }),
      refreshRatingSummary: whenCached(properties.refreshRatingSummary, async (id) => {
        await properties.refreshRatingSummary(id);
        expireTags(await listing(id));
      }),
    },
    ratings: {
      ...ratings,
      upsert: (rating) => then(ratings.upsert(rating), () => [TAGS.ratings(rating.propertyId)]),
      // The listing's own page and its cards show the count and average too.
      delete: whenCached(ratings.delete, async (propertyId, userId) => {
        const removed = await ratings.delete(propertyId, userId);
        expireTags([TAGS.ratings(propertyId), ...(await listing(propertyId))]);
        return removed;
      }),
    },
  };
}
