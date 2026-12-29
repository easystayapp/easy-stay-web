/**
 * The admin console's GET cache, in memory for this tab: stale-while-revalidate keyed by path.
 * A page opened again shows what it had at once and asks again in the background; requests for
 * the same path at the same time share one fetch; a reload (after an action) always fetches, and a
 * late answer to an older request never replaces a newer one. Nothing is written to disk, and it
 * is emptied when the signed-in account changes.
 */

export interface AdminGetState<T = unknown> {
  data: T | null;
  error: string | null;
  /**
   * What the server sent with a refusal, by field or as a machine-readable `reason`
   * ("team_added"); null with no error, or one that carried none. Pages branch on this, never on the words of `error`.
   */
  errorDetails: Record<string, string> | null;
  /** A request for this path is in flight. */
  loading: boolean;
}

interface Entry {
  state: AdminGetState;
  /** When the data last arrived; -Infinity when there is none or it was marked stale. */
  at: number;
  /** The last request started, and the newest one whose answer was applied. */
  seq: number;
  applied: number;
  /** The newest request that came back with data (0: none yet). */
  good: number;
  pending: number;
  inflight: Promise<void> | null;
  subs: Set<() => void>;
}

/** Opening a page again within this long reuses its data without asking again. */
export const ADMIN_FRESH_MS = 15_000;
/** Paths kept; the least recently fetched unwatched ones go first. */
const MAX_ENTRIES = 100;

/** Before anything for a path has loaded: the same object every time, as useSyncExternalStore needs. */
export const ADMIN_LOADING: AdminGetState<never> = Object.freeze({ data: null, error: null, errorDetails: null, loading: true });
export const ADMIN_IDLE: AdminGetState<never> = Object.freeze({ data: null, error: null, errorDetails: null, loading: false });

/** The `details` an error carries (AdminApiError does), when they are a plain object. */
function detailsOf(err: unknown): Record<string, string> | null {
  const d = (err as { details?: unknown } | null)?.details;
  return d && typeof d === "object" ? (d as Record<string, string>) : null;
}

export function createAdminCache(fetcher: (path: string) => Promise<unknown>, clock: () => number = Date.now) {
  const entries = new Map<string, Entry>();

  const entry = (path: string): Entry => {
    let e = entries.get(path);
    if (!e) {
      e = { state: ADMIN_LOADING, at: -Infinity, seq: 0, applied: 0, good: 0, pending: 0, inflight: null, subs: new Set() };
      entries.set(path, e);
      prune();
    }
    return e;
  };

  const set = (e: Entry, next: Partial<AdminGetState>) => {
    e.state = { ...e.state, ...next };
    e.subs.forEach((cb) => cb());
  };

  const age = (e: Entry) => (Number.isFinite(e.at) ? e.at : 0);

  function prune() {
    if (entries.size <= MAX_ENTRIES) return;
    const idle = [...entries].filter(([, e]) => e.subs.size === 0 && e.pending === 0).sort((a, b) => age(a[1]) - age(b[1]));
    for (const [path] of idle.slice(0, entries.size - MAX_ENTRIES)) entries.delete(path);
  }

  /**
   * Fetches `path` unless its data is fresh or a fetch is already on its way. `force` (a reload)
   * always fetches, so what comes back was asked for after whatever the caller just changed.
   */
  function revalidate(path: string, { force = false }: { force?: boolean } = {}): Promise<void> {
    const e = entry(path);
    if (!force) {
      if (e.inflight) return e.inflight;
      if (clock() - e.at < ADMIN_FRESH_MS) return Promise.resolve();
    }
    const seq = ++e.seq;
    e.pending++;
    if (!e.state.loading) set(e, { loading: true });
    const run = fetcher(path).then(
      (data) => {
        if (seq < e.applied) return;
        e.applied = seq;
        e.good = seq;
        e.at = clock();
        set(e, { data, error: null, errorDetails: null });
      },
      (err: unknown) => {
        // A failure keeps what was there: a page with data stays readable and shows the error.
        if (seq < e.applied) return;
        e.applied = seq;
        set(e, { error: err instanceof Error ? err.message : String(err), errorDetails: detailsOf(err) });
      },
    ).finally(() => {
      e.pending--;
      if (e.inflight === run) e.inflight = null;
      if (e.pending === 0) set(e, { loading: false });
    });
    e.inflight = run;
    return run;
  }

  return {
    snapshot<T>(path: string): AdminGetState<T> {
      return (entries.get(path)?.state ?? ADMIN_LOADING) as AdminGetState<T>;
    },

    subscribe(path: string, cb: () => void): () => void {
      const e = entry(path);
      e.subs.add(cb);
      return () => {
        e.subs.delete(cb);
      };
    },

    revalidate,

    /**
     * Always fetches, and resolves true when the path then holds an answer asked for no earlier than
     * this call. An edit form starts from that and never from what was kept: a kept answer can be
     * older than the last save, and saving it again would undo that save.
     */
    refetch(path: string): Promise<boolean> {
      const e = entry(path);
      const mine = e.seq + 1;
      return revalidate(path, { force: true }).then(() => e.good >= mine);
    },

    /** After an action: everything kept may be out of date, so the next page opened asks again (and still shows the old data meanwhile). */
    markAllStale() {
      entries.forEach((e) => (e.at = -Infinity));
    },

    /** Forgets everything (another account signed in). Pages still open load again as the new account. */
    clear() {
      for (const [path, e] of [...entries]) {
        if (e.subs.size === 0) {
          entries.delete(path);
          continue;
        }
        e.at = -Infinity;
        e.applied = e.seq + 1; // answers already on their way were asked for by the last account
        set(e, { data: null, error: null });
        void revalidate(path, { force: true });
      }
    },
  };
}

export type AdminCache = ReturnType<typeof createAdminCache>;
