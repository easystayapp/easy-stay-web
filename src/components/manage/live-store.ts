import type { Unsubscribe } from "firebase/firestore";

/**
 * What a live list shows: null until its first answer; an error keeps the last data, and stays
 * until the list is started again (a list made of several listeners can still answer from the
 * others after one of them failed).
 */
export interface LiveSnap<T = unknown> {
  data: T | null;
  error: string | null;
}

type Subscribe<T> = (onData: (v: T) => void, onError: (e: Error) => void) => Unsubscribe;

interface Live {
  /** The account it was read for: another account signing in drops it. */
  owner: string;
  snap: LiveSnap;
  /** How it was last subscribed: what `retry` starts again. */
  subscribe: Subscribe<never>;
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
 * The lists a key is one of: the key without its last part ("u1|skips:b1:20261212" is one of
 * "u1|skips:b1", a complaint's "u1|messages:c7" one of "u1|messages"). A key with no ":" is alone.
 */
export const liveFamily = (key: string) => (key.includes(":") ? key.slice(0, key.lastIndexOf(":")) : key);

/**
 * Live lists shared by key: every page showing a key shares one Firestore listener, counted by its
 * watchers. When the last one leaves, the listener stays up for `graceMs` and a page opening it
 * again gets the last answer at once; after that it stops. Of the keys of one family (the days of
 * a place's meal skips, the threads of complaints) only the one left last waits like that: stepping
 * through twenty days keeps the day before, not twenty listeners. Keys carry the account, and
 * `forgetOthers` stops every list read for another account (sign-out, switch of account).
 */
export function createLiveStore(graceMs = LIVE_GRACE_MS) {
  const lives = new Map<string, Live>();
  /** Per family, the key left last: the one that waits out the grace period. */
  const resting = new Map<string, string>();

  const notify = (live: Live) => live.watchers.forEach((cb) => cb());

  function start<T>(key: string, live: Live, subscribe: Subscribe<T>) {
    // Starting again: what was left of the last subscription (the parts that hadn't failed) goes first.
    live.stop?.();
    live.stop = null;
    live.dead = false;
    live.subscribe = subscribe as Subscribe<never>;
    let current = true;
    const stop = subscribe(
      (data) => {
        if (!current || lives.get(key) !== live) return;
        // After a failure the listener (or a part of it) has ended: its error stays until a new start.
        live.snap = { data, error: live.dead ? live.snap.error : null };
        notify(live);
      },
      (e) => {
        if (!current) return;
        live.dead = true;
        if (lives.get(key) !== live) return;
        live.snap = { data: live.snap.data, error: e.message };
        notify(live);
      },
    );
    const off = () => {
      current = false;
      stop();
    };
    if (live.dead) off();
    else live.stop = off;
  }

  function end(key: string, live: Live) {
    if (live.timer) clearTimeout(live.timer);
    live.timer = null;
    live.stop?.();
    live.stop = null;
    if (lives.get(key) === live) lives.delete(key);
    if (resting.get(liveFamily(key)) === key) resting.delete(liveFamily(key));
  }

  return {
    snapshot<T>(key: string): LiveSnap<T> {
      return (lives.get(key)?.snap ?? LIVE_EMPTY) as LiveSnap<T>;
    },

    /** Starts watching `key` (subscribing on first use, or again after a failure); returns the release. */
    watch<T>(key: string, owner: string, subscribe: Subscribe<T>, onChange: () => void): () => void {
      let live = lives.get(key);
      if (!live) {
        live = { owner, snap: LIVE_EMPTY, subscribe: subscribe as Subscribe<never>, watchers: new Set(), stop: null, dead: false, timer: null };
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
        if (held.dead) return end(key, held);
        // Only the key left last waits: the sibling that was waiting is superseded and stops now.
        const family = liveFamily(key);
        const before = resting.get(family);
        const old = before !== undefined && before !== key ? lives.get(before) : undefined;
        if (before !== undefined && old && old.watchers.size === 0) end(before, old);
        resting.set(family, key);
        held.timer = setTimeout(() => end(key, held), graceMs);
      };
    },

    /** Starts a failed list again for the pages showing it; nothing happens to one that is working. */
    retry(key: string) {
      const live = lives.get(key);
      if (live?.dead) start(key, live, live.subscribe);
    },

    /** Stops every list read for another account than `owner` (empty: signed out, so all of them). */
    forgetOthers(owner: string) {
      for (const [key, live] of [...lives]) if (live.owner !== owner || !owner) end(key, live);
    },

    /** How many listeners are up (for tests). */
    size: () => lives.size,
  };
}
