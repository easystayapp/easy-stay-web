/**
 * Expires cache tags right after this server's own writes, so the person who made a change sees
 * it on their next page. The `cacheSync` Cloud Function expires the same tags for every write
 * (this server's included) about a second later; this only closes that gap. Writes that no
 * cached read depends on (views, saved, contacts, enquiries, …) pass straight through.
 */
import { expireTags, TAGS } from "../cache";
import { COLLECTIONS } from "./firestore/schema";
import { PATHS, type DocStore, type Repositories } from "./types";

/**
 * Tags of a cached read that a write to `path/id` changes, for writes through the generic
 * `docs()` and `batch()` stores (admin tools write listings and users that way, e.g. a block).
 * A listing's owner tag needs the owner id, which these writes don't carry: the Cloud Function
 * expires it. Nothing moderation depends on is behind that tag (only the owner's stats).
 */
export function tagsForDoc(path: string, id: string): string[] {
  switch (path) {
    case PATHS.safety:
      return [TAGS.listing(id), TAGS.safety];
    case COLLECTIONS.properties:
      return [TAGS.listings, TAGS.listing(id)];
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

const TAGGED_PATHS = new Set<string>([PATHS.safety, COLLECTIONS.properties, COLLECTIONS.users, COLLECTIONS.reviews]);

function taggedDocs<T extends { id: string }>(store: DocStore<T>, path: string): DocStore<T> {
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
  const listing = (id: string) => [TAGS.listings, TAGS.listing(id)];
  return {
    ...r,
    docs: <T extends { id: string }>(path: string) => taggedDocs(r.docs<T>(path), path),
    batch: (ops) => then(r.batch(ops), () => ops.flatMap((o) => tagsForDoc(o.path, o.id))),
    content: {
      ...content,
      // City labels are also written into every listing read.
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
      create: (data) => then(properties.create(data), (p) => [...listing(p.id), TAGS.owner(p.ownerId)]),
      update: (id, patch) => then(properties.update(id, patch), () => listing(id)),
      delete: (id) => then(properties.delete(id), () => listing(id)),
      linkUnit: (id, unitId, beds) => then(properties.linkUnit(id, unitId, beds), () => listing(id)),
      setSlug: (id, slug) => then(properties.setSlug(id, slug), () => listing(id)),
      transferOwner: (from, to) =>
        then(properties.transferOwner(from, to), (ids) => [TAGS.listings, TAGS.owner(from), TAGS.owner(to), ...ids.map((id) => TAGS.listing(id))]),
      refreshRatingSummary: (id) => then(properties.refreshRatingSummary(id), () => listing(id)),
    },
    ratings: {
      ...ratings,
      upsert: (rating) => then(ratings.upsert(rating), () => [TAGS.ratings(rating.propertyId)]),
      // The listing's own page shows the count and average too.
      delete: (propertyId, userId) => then(ratings.delete(propertyId, userId), () => [TAGS.ratings(propertyId), ...listing(propertyId)]),
    },
  };
}
