import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LIVE_EMPTY, createLiveStore } from "./live-store";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A fake Firestore listener: counts subscriptions and lets the test push answers. */
function source<T>() {
  const s = { subscribed: 0, stopped: 0, push: (() => {}) as (v: T) => void, fail: (() => {}) as (e: Error) => void };
  const subscribe = (onData: (v: T) => void, onError: (e: Error) => void) => {
    s.subscribed++;
    s.push = onData;
    s.fail = onError;
    return () => void s.stopped++;
  };
  return { s, subscribe };
}

test("pages showing the same list share one listener", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number[]>();
  const a = vi.fn();
  const b = vi.fn();
  store.watch("u1|staff", "u1", subscribe, a);
  store.watch("u1|staff", "u1", subscribe, b);
  expect(s.subscribed).toBe(1);
  s.push([1]);
  expect(store.snapshot("u1|staff")).toEqual({ data: [1], error: null });
  expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
});

test("coming back within the grace period gets the last answer at once, with no new read", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number[]>();
  const release = store.watch("k", "u1", subscribe, () => {});
  s.push([1, 2]);
  release();
  vi.advanceTimersByTime(999);
  store.watch("k", "u1", subscribe, () => {});
  expect(s.subscribed).toBe(1);
  expect(s.stopped).toBe(0);
  expect(store.snapshot("k").data).toEqual([1, 2]);
});

test("after the grace period the listener stops and the list is forgotten", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number>();
  store.watch("k", "u1", subscribe, () => {})();
  vi.advanceTimersByTime(1000);
  expect(s.stopped).toBe(1);
  expect(store.snapshot("k")).toBe(LIVE_EMPTY);
  store.watch("k", "u1", subscribe, () => {});
  expect(s.subscribed).toBe(2);
});

test("a failed listener keeps its data with the error, and starts again for the next page", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number>();
  const release = store.watch("k", "u1", subscribe, () => {});
  s.push(5);
  s.fail(new Error("Missing or insufficient permissions."));
  expect(store.snapshot("k")).toEqual({ data: 5, error: "Missing or insufficient permissions." });
  release();
  expect(store.size()).toBe(0); // nothing to keep alive
  store.watch("k", "u1", subscribe, () => {});
  expect(s.subscribed).toBe(2);
});

test("signing out or another account signing in stops the other account's lists", () => {
  const store = createLiveStore(1000);
  const one = source<number>();
  const two = source<number>();
  store.watch("u1|board", "u1", one.subscribe, () => {})();
  store.watch("u2|board", "u2", two.subscribe, () => {});
  store.forgetOthers("u2");
  expect([one.s.stopped, two.s.stopped, store.size()]).toEqual([1, 0, 1]);
  store.forgetOthers("");
  expect([two.s.stopped, store.size()]).toEqual([1, 0]);
});

test("stepping through days keeps only the last one left: an older sibling stops at once", () => {
  const store = createLiveStore(1000);
  const days = [source<number>(), source<number>(), source<number>()];
  const keys = ["u1|skips:b1:20261210", "u1|skips:b1:20261211", "u1|skips:b1:20261212"];
  const away = source<number>();
  store.watch("u1|away:b1", "u1", away.subscribe, () => {});
  // React releases the day that was showing, then watches the next.
  let release = store.watch(keys[0], "u1", days[0].subscribe, () => {});
  release();
  release = store.watch(keys[1], "u1", days[1].subscribe, () => {});
  expect(days[0].s.stopped).toBe(0); // the day just left waits, so going back is instant
  release();
  expect(days[0].s.stopped).toBe(1); // superseded by the day left after it
  expect(days[1].s.stopped).toBe(0);
  store.watch(keys[2], "u1", days[2].subscribe, () => {});
  expect(store.size()).toBe(3); // the day showing, the one before it, and the away list
  expect(away.s.stopped).toBe(0); // another kind of list is never touched
  vi.advanceTimersByTime(1000);
  expect(days[1].s.stopped).toBe(1);
  expect(store.size()).toBe(2);
});

test("a sibling that a page still shows is never stopped by another one being left", () => {
  const store = createLiveStore(1000);
  const one = source<number>();
  const two = source<number>();
  store.watch("u1|messages:c1", "u1", one.subscribe, () => {});
  store.watch("u1|messages:c2", "u1", two.subscribe, () => {})();
  store.watch("u1|messages:c1", "u1", one.subscribe, () => {})();
  expect([one.s.stopped, two.s.stopped]).toEqual([0, 0]); // c1 is still open elsewhere; c2 is the one resting
  expect(store.size()).toBe(2);
});

test("going back to the day left before last starts it again", () => {
  const store = createLiveStore(1000);
  const a = source<number>();
  const b = source<number>();
  store.watch("u1|skips:b1:1", "u1", a.subscribe, () => {})();
  store.watch("u1|skips:b1:2", "u1", b.subscribe, () => {})();
  expect(a.s.stopped).toBe(1);
  store.watch("u1|skips:b1:1", "u1", a.subscribe, () => {});
  expect(a.s.subscribed).toBe(2);
  expect(store.snapshot("u1|skips:b1:1")).toBe(LIVE_EMPTY);
});

test("an answer after a failure doesn't hide the failure (one part of a merged list still answers)", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number[]>();
  store.watch("k", "u1", subscribe, () => {});
  s.fail(new Error("Couldn't load part of this."));
  s.push([1]);
  expect(store.snapshot("k")).toEqual({ data: [1], error: "Couldn't load part of this." });
});

test("starting a failed list again stops what was left of the old one, and a clean answer clears the error", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number[]>();
  store.watch("k", "u1", subscribe, () => {});
  s.push([1]);
  s.fail(new Error("Couldn't load part of this."));
  store.watch("k", "u1", subscribe, () => {}); // a second page opens it
  expect([s.subscribed, s.stopped]).toEqual([2, 1]);
  s.push([1, 2]);
  expect(store.snapshot("k")).toEqual({ data: [1, 2], error: null });
});

test("a failed list can be started again by the page showing it", () => {
  const store = createLiveStore(1000);
  const { s, subscribe } = source<number[]>();
  const changed = vi.fn();
  store.watch("k", "u1", subscribe, changed);
  store.retry("k"); // nothing failed: nothing to do
  expect(s.subscribed).toBe(1);
  s.fail(new Error("Couldn't load this."));
  store.retry("k");
  expect([s.subscribed, s.stopped]).toEqual([2, 1]);
  s.push([3]);
  expect(store.snapshot("k")).toEqual({ data: [3], error: null });
  store.retry("gone"); // a list nobody holds
});
