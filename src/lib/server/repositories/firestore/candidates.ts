/**
 * The read behind every public list of listings (`findCandidates`): which Firestore query it is,
 * and under which key and tags its result is kept in the shared cache.
 */
import type { Query, QuerySnapshot } from "firebase-admin/firestore";
import { TAGS } from "../../cache";
import { withIndexFallback } from "./index-fallback";
import { STATUS } from "./schema";

/** Firestore's `in` takes 30 values at most. A city has six spellings at most. */
const MAX_IN = 30;

/**
 * The newest `limit` live listings: of one city when its spellings are given (the listing's
 * stored `city` is one of them), of every city when not. Documents here carry no contact numbers.
 *
 * The city query needs the composite index (status asc, city asc, publishedAt desc) from
 * firestore.indexes.json. Until it is built the read of every city answers instead, as it did
 * before cities were read apart: the caller matches the city in memory either way.
 */
export function readCandidates(props: Query, limit: number, spellings: readonly string[]): Promise<QuerySnapshot> {
  const live = props.where("status", "==", STATUS.out("active"));
  const everyCity = () => live.orderBy("publishedAt", "desc").limit(limit).get();
  if (!spellings.length) return everyCity();
  const oneCity = () => live.where("city", "in", spellings.slice(0, MAX_IN)).orderBy("publishedAt", "desc").limit(limit).get();
  return withIndexFallback("properties by status, city, publishedAt desc", oneCity, everyCity);
}

export interface CandidatesEntry {
  /** The same value for the same read: names it in this server's own short-lived cache. */
  id: string;
  /** The shared cache's key (bump the version when the stored shape changes). */
  key: string[];
  tags: string[];
}

/**
 * Where one read is kept. A city's list is expired by the tag of any of its spellings, so a
 * change to a listing only empties the lists of the city it is in; a list of every city is
 * expired with any listing. `listings` is on both: expiring it still empties them all.
 */
export function candidatesEntry(limit: number, spellings: readonly string[]): CandidatesEntry {
  const city = spellings.length ? spellings.join("|") : "*";
  const tags = spellings.length ? spellings.map((s) => TAGS.listingsIn(s)) : [TAGS.listingsAnywhere];
  return { id: `${city}/${limit}`, key: ["candidates", "v2", city, String(limit)], tags: [...new Set([TAGS.listings, ...tags])] };
}
