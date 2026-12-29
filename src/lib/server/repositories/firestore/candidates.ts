/**
 * The read behind every public list of listings (`findCandidates`): which Firestore query it is,
 * and under which key and tags its result is kept in the shared cache.
 */
import type { Query, QuerySnapshot } from "firebase-admin/firestore";
import { TAGS, type CachedRead } from "../../cache";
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

/**
 * How long a shared list lives when the notice that a listing changed never arrives: a paused or
 * blocked listing is off every list within five minutes, whatever was lost. A list someone asks
 * for is then read again, whole (up to its limit, for its city); one nobody asks for is not.
 */
export const CANDIDATES_REVALIDATE_S = 300;

export interface CandidatesEntry extends Pick<CachedRead<unknown>, "key" | "tags" | "revalidate" | "neverStale"> {
  /** The same value for the same read: names it in this server's own short-lived cache. */
  id: string;
}

/**
 * Where one read is kept, and for how long. A city's list is expired by the tag of any of its
 * spellings, so a change to a listing only empties the lists of the city it is in; a list of
 * every city is expired with any listing. `listings` is on both: expiring it still empties them
 * all. `neverStale`: a list past its five minutes is read again, never handed back as it is.
 */
export function candidatesEntry(limit: number, spellings: readonly string[]): CandidatesEntry {
  const city = spellings.length ? spellings.join("|") : "*";
  const tags = spellings.length ? spellings.map((s) => TAGS.listingsIn(s)) : [TAGS.listingsAnywhere];
  return {
    id: `${city}/${limit}`,
    // Bump the version when the stored shape changes.
    key: ["candidates", "v2", city, String(limit)],
    tags: [...new Set([TAGS.listings, ...tags])],
    revalidate: CANDIDATES_REVALIDATE_S,
    neverStale: true,
  };
}
