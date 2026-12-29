/**
 * A small counter that caps how often one signed-in person may do something: reveal owners'
 * numbers, ask for upload URLs, file reports. One document per key in `rateLimits` (server-only:
 * the shared rules give clients no access to it), holding the count of the current window.
 *
 * Windows are fixed and line up with the IST clock, so a day's window is the IST calendar day and
 * an hour's starts on the half hour UTC. A window that is over is simply overwritten by the next
 * one; `expiresAt` lets a Firestore TTL policy remove counters nobody uses any more.
 */
import { DomainError } from "@/lib/domain/errors";
import { PATHS, type DocStore, type Repositories } from "./repositories/types";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 330 * 60_000;
/** How long a finished window's counter is kept before a TTL policy may delete it. */
const KEEP_MS = DAY_MS;

interface LimitDoc {
  id: string;
  count: number;
  /** When the window this count belongs to ends (ms). */
  resetAt: number;
  expiresAt: Date;
}

export interface LimitResult {
  /** False when `max` was already reached in this window: the caller must refuse. */
  ok: boolean;
  remaining: number;
  /** When the window ends and counting starts again (ms). */
  resetAt: number;
}

/** Firestore document ids can't contain "/"; keep keys readable and bounded. */
const docId = (key: string) => key.replace(/[^A-Za-z0-9_:.-]/g, "-").slice(0, 200);

/**
 * Counts one more use of `key` in the current window of `windowMs`, unless `max` is reached.
 * Counted and checked in one transaction, so requests made at the same moment can't slip past.
 * Name keys `what:{uid}`.
 */
export async function limit(repos: Repositories, key: string, max: number, windowMs: number, now = Date.now()): Promise<LimitResult> {
  const resetAt = (Math.floor((now + IST_OFFSET_MS) / windowMs) + 1) * windowMs - IST_OFFSET_MS;
  const id = docId(key);
  const store = repos.docs<LimitDoc>(PATHS.rateLimits);
  // A count from any other window is over.
  const usedIn = (cur: LimitDoc | null) => (cur && cur.resetAt === resetAt && Number.isFinite(cur.count) ? cur.count : 0);
  const refused: LimitResult = { ok: false, remaining: 0, resetAt };
  const taken = (used: number): LimitResult => ({ ok: true, remaining: max - used - 1, resetAt });
  const next = (used: number) => ({ count: used + 1, resetAt, expiresAt: new Date(resetAt + KEEP_MS) });

  // Every store here has `update`; one written for another database may not.
  if (typeof (store as Partial<DocStore<LimitDoc>>).update === "function") {
    return store.update<LimitResult>(id, (cur) => {
      const used = usedIn(cur);
      return used >= max ? { result: refused } : { next: next(used), result: taken(used) };
    });
  }
  // A store without transactions: read, then write. Two requests at once may both count as one.
  const used = usedIn(await store.get(id));
  if (used >= max) return refused;
  await store.merge(id, next(used));
  return taken(used);
}

/**
 * `limit`, as a guard: throws a `not_eligible` error with `message` once the cap is reached.
 * If the counter itself can't be read or written the request goes through (and the failure is
 * logged): a counter problem must not take uploads or contact down with it.
 */
export async function enforceLimit(repos: Repositories, key: string, max: number, windowMs: number, message: string): Promise<void> {
  let result: LimitResult;
  try {
    result = await limit(repos, key, max, windowMs);
  } catch (err) {
    console.error(`[rate-limit] ${key} could not be counted:`, err);
    return;
  }
  if (!result.ok) throw new DomainError("not_eligible", message);
}

/**
 * The caps on what one signed-in person may do, by name. Generous for real use (a listing has a
 * dozen photos; nobody files twenty reports a day), tight enough that a script can't fill the
 * bucket or the team's queue.
 */
export const USER_LIMITS = {
  /** Photo upload tickets (and uploads through the server), per owner. */
  uploads: { max: 60, windowMs: HOUR_MS, message: "You've uploaded a lot of photos in the last hour. Try again in a little while." },
  /** Reports and grievances filed. */
  reports: { max: 20, windowMs: DAY_MS, message: "You've sent a lot of reports today. Try again tomorrow." },
  /** Verification documents (KYC, NOC) uploaded. */
  documents: { max: 20, windowMs: DAY_MS, message: "You've uploaded a lot of documents today. Try again tomorrow." },
} as const;

/** Counts one use of a named cap for this person, or throws its message when the cap is reached. */
export function enforceUserLimit(repos: Repositories, uid: string, name: keyof typeof USER_LIMITS): Promise<void> {
  const { max, windowMs, message } = USER_LIMITS[name];
  return enforceLimit(repos, `${name}:${uid}`, max, windowMs, message);
}
