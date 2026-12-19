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
