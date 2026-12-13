/**
 * Expires cache tags right after this server's own writes, so the person who made a change sees
 * it on their next page. The `cacheSync` Cloud Function expires the same tags for every write
 * (this server's included) about a second later; this only closes that gap. Writes that no
 * cached read depends on (views, saved, contacts, enquiries, …) pass straight through.
 */
import { expireTags, TAGS } from "../cache";
import { PATHS, type DocStore, type Repositories } from "./types";

/** Tags of a cached read that a write to `path/id` changes. */
export function tagsForDoc(path: string, id: string): string[] {
  if (path === PATHS.safety) return [TAGS.listing(id)];
  return [];
}

async function then<T>(write: Promise<T>, tags: (result: T) => string[]): Promise<T> {
  const result = await write;
  expireTags(tags(result));
  return result;
}

function taggedDocs<T extends { id: string }>(store: DocStore<T>, path: string): DocStore<T> {
  if (path !== PATHS.safety) return store;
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
      refreshRatingSummary: (id) => then(properties.refreshRatingSummary(id), () => listing(id)),
    },
    ratings: {
      ...ratings,
      upsert: (rating) => then(ratings.upsert(rating), () => [TAGS.ratings(rating.propertyId)]),
    },
  };
}
