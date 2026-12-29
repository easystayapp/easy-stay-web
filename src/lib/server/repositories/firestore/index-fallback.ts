/**
 * A query that sorts needs a composite index (firestore.indexes.json), and the code can go live
 * before the index is deployed and built. Until then Firestore refuses the query; this runs one
 * that needs no new index instead, so the page still answers, and says once which index is missing.
 */

/** gRPC FAILED_PRECONDITION: what Firestore answers when a query has no index yet. */
const FAILED_PRECONDITION = 9;

const warned = new Set<string>();

function isMissingIndex(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return e?.code === FAILED_PRECONDITION && /index/i.test(String(e.message ?? ""));
}

export async function withIndexFallback<T>(what: string, ordered: () => Promise<T>, plain: () => Promise<T>): Promise<T> {
  try {
    return await ordered();
  } catch (err) {
    if (!isMissingIndex(err)) throw err;
    if (!warned.has(what)) {
      warned.add(what);
      console.warn(`[firestore] no index yet for "${what}": using the query that needs none. Deploy firestore.indexes.json.`);
    }
    return plain();
  }
}

/** For unit tests. */
export const _resetWarned = () => warned.clear();
