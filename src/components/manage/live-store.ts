import type { Unsubscribe } from "firebase/firestore";

/** What a live list shows: null until its first answer; an error keeps the last data. */
export interface LiveSnap<T = unknown> {
  data: T | null;
  error: string | null;
}

type Subscribe<T> = (onData: (v: T) => void, onError: (e: Error) => void) => Unsubscribe;

interface Live {
  /** The account it was read for: another account signing in drops it. */
  owner: string;
  snap: LiveSnap;
  watchers: Set<() => void>;
  stop: Unsubscribe | null;
  /** The listener failed (Firestore ends a listener on error); the next page to open it starts again. */
  dead: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

export const LIVE_EMPTY: LiveSnap<never> = Object.freeze({ data: null, error: null });

/** How long a list nobody shows stays subscribed, so going back to its page is instant and re-reads nothing. */
export const LIVE_GRACE_MS = 2 * 60_000;

/**
 * Live lists shared by key: every page showing a key shares one Firestore listener, counted by its
 * watchers. When the last one leaves, the listener stays up for `graceMs` and a page opening it
 * again gets the last answer at once; after that it stops. Keys carry the account, and
 * `forgetOthers` stops every list read for another account (sign-out, switch of account).
 */
export function createLiveStore(graceMs = LIVE_GRACE_MS) {
  const lives = new Map<string, Live>();

  const notify = (live: Live) => live.watchers.forEach((cb) => cb());

  function start<T>(key: string, live: Live, subscribe: Subscribe<T>) {
    live.dead = false;
    const stop = subscribe(
      (data) => {
        if (lives.get(key) !== live) return;
        live.snap = { data, error: null };
        notify(live);
      },
      (e) => {
        live.dead = true;
        if (lives.get(key) !== live) return;
        live.snap = { data: live.snap.data, error: e.message };
        notify(live);
      },
    );
    if (live.dead) stop();
    else live.stop = stop;
  }

  function end(key: string, live: Live) {
    if (live.timer) clearTimeout(live.timer);
    live.timer = null;
    live.stop?.();
    live.stop = null;
    if (lives.get(key) === live) lives.delete(key);
  }

  return {
    snapshot<T>(key: string): LiveSnap<T> {
      return (lives.get(key)?.snap ?? LIVE_EMPTY) as LiveSnap<T>;
    },

    /** Starts watching `key` (subscribing on first use, or again after a failure); returns the release. */
    watch<T>(key: string, owner: string, subscribe: Subscribe<T>, onChange: () => void): () => void {
      let live = lives.get(key);
      if (!live) {
        live = { owner, snap: LIVE_EMPTY, watchers: new Set(), stop: null, dead: false, timer: null };
        lives.set(key, live);
        start(key, live, subscribe);
      } else {
        if (live.timer) clearTimeout(live.timer);
        live.timer = null;
        if (live.dead) start(key, live, subscribe);
      }
      const held = live;
      held.watchers.add(onChange);
      return () => {
        held.watchers.delete(onChange);
        if (held.watchers.size > 0 || lives.get(key) !== held) return;
        if (held.dead) end(key, held);
        else held.timer = setTimeout(() => end(key, held), graceMs);
      };
    },

    /** Stops every list read for another account than `owner` (empty: signed out, so all of them). */
    forgetOthers(owner: string) {
      for (const [key, live] of [...lives]) if (live.owner !== owner || !owner) end(key, live);
    },

    /** How many listeners are up (for tests). */
    size: () => lives.size,
  };
}
