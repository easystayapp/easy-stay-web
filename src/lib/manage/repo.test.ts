import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ManageError, PENDING_MESSAGE, isPending } from "./models";
import { RENT_DENIED, loadErrorText, mergeLive, network, onLateFailure } from "./repo";

/** A fake live list: the test pushes answers and failures. */
function part<T>() {
  const p = { push: (() => {}) as (all: T[]) => void, fail: (() => {}) as (e: Error) => void, stopped: 0 };
  const live = (onData: (all: T[]) => void, onError: (e: Error) => void) => {
    p.push = onData;
    p.fail = onError;
    return () => void p.stopped++;
  };
  return { p, live };
}
const denied = () => Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });

describe("several live lists as one", () => {
  test("answers once every part has, then on each change", () => {
    const a = part<number>();
    const b = part<number>();
    const seen: number[][] = [];
    const stop = mergeLive([a.live, b.live], (all) => seen.push(all), () => {});
    a.p.push([1]);
    expect(seen).toEqual([]);
    b.p.push([2]);
    a.p.push([1, 3]);
    expect(seen).toEqual([[1, 2], [1, 3, 2]]);
    stop();
    expect([a.p.stopped, b.p.stopped]).toEqual([1, 1]);
  });

  test("a part that fails keeps what it last said, and nothing new is announced", () => {
    const a = part<number>();
    const b = part<number>();
    const seen: number[][] = [];
    const errors: Error[] = [];
    mergeLive([a.live, b.live], (all) => seen.push(all), (e) => errors.push(e));
    a.p.push([1]);
    b.p.push([2]);
    b.p.fail(denied());
    expect(errors).toHaveLength(1);
    expect(seen).toEqual([[1, 2]]); // no empty list in place of b's
    a.p.push([5]);
    expect(seen.at(-1)).toEqual([5, 2]); // b's last answer stays
  });

  test("on the first load a part that fails is reported, and the rest still shows", () => {
    const a = part<number>();
    const b = part<number>();
    const calls: string[] = [];
    mergeLive([a.live, b.live], (all) => calls.push(`data:${all.join()}`), () => calls.push("error"));
    a.p.push([1]);
    b.p.fail(denied());
    expect(calls).toEqual(["error", "data:1"]);
  });

  test("on the first load nothing is announced when no part has anything", () => {
    const a = part<number>();
    const b = part<number>();
    const seen: number[][] = [];
    const errors: Error[] = [];
    mergeLive([a.live, b.live], (all) => seen.push(all), (e) => errors.push(e));
    a.p.fail(denied());
    b.p.fail(denied());
    expect(seen).toEqual([]); // an error, never an empty dashboard
    expect(errors).toHaveLength(2);
  });

  test("no parts is an empty list at once", () => {
    const seen: number[][] = [];
    mergeLive<number>([], (all) => seen.push(all), () => {});
    expect(seen).toEqual([[]]);
  });
});

describe("why a live list stopped, in words", () => {
  test("never Firebase's own text", () => {
    const texts = [denied(), Object.assign(new Error("x"), { code: "unavailable" }), Object.assign(new Error("x"), { code: "firestore/resource-exhausted" }), new Error("INTERNAL ASSERTION FAILED")].map(loadErrorText);
    for (const t of texts) expect(t).not.toMatch(/permission|insufficient|INTERNAL|firestore/i);
    expect(texts[0]).toContain("access");
    expect(texts[1]).toContain("connection");
    expect(new Set(texts).size).toBe(4);
  });

  test("the repository's own errors keep their words", () => {
    expect(loadErrorText(new ManageError("ownerToolsOff"))).toBe(new ManageError("ownerToolsOff").message);
  });
});

describe("waiting for Firestore", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const never = <T,>() => new Promise<T>(() => {});
  const caught = async (work: Promise<unknown>) => work.then(() => null, (e: unknown) => e as ManageError);

  test("a read that gets no answer is a network failure", async () => {
    const result = caught(network(never()));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toMatchObject({ kind: "network" });
  });

  test("a write that gets no answer is pending, not failed: it is still queued", async () => {
    const result = caught(network(never(), { write: true }));
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await result;
    expect(e).toMatchObject({ kind: "pending", message: PENDING_MESSAGE });
    expect(isPending(e)).toBe(true);
    expect(isPending(new ManageError("network"))).toBe(false);
  });

  test("a pending write that is refused later is reported to whoever listens", async () => {
    const late: string[] = [];
    const stop = onLateFailure((e) => late.push(e.message));
    let refuse: (e: Error) => void = () => {};
    const result = caught(network(new Promise<void>((_, reject) => (refuse = reject)), { write: true, denied: RENT_DENIED }));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toMatchObject({ kind: "pending" });
    refuse(denied());
    await vi.advanceTimersByTimeAsync(0);
    expect(late).toEqual([RENT_DENIED]);
    stop();
  });

  test("a write that lands in time says nothing afterwards", async () => {
    const late: string[] = [];
    const stop = onLateFailure((e) => late.push(e.message));
    await expect(network(Promise.resolve(7), { write: true })).resolves.toBe(7);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(late).toEqual([]);
    stop();
  });

  test("a refusal reads as lost access, or as the write's own reason", async () => {
    expect(await caught(network(Promise.reject(denied())))).toMatchObject({ kind: "ownerToolsOff", message: expect.stringContaining("access to this property") });
    const rent = await caught(network(Promise.reject(denied()), { write: true, denied: RENT_DENIED }));
    expect(rent).toMatchObject({ kind: "ownerToolsOff", message: RENT_DENIED });
    expect(RENT_DENIED).toContain("clock");
  });

  test("a dropped connection is a network failure for a write too", async () => {
    expect(await caught(network(Promise.reject(Object.assign(new Error("x"), { code: "unavailable" })), { write: true }))).toMatchObject({ kind: "network" });
  });
});
