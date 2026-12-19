import { beforeEach, expect, test } from "vitest";
import { memoized, resetMemo } from "./memo";

beforeEach(() => resetMemo());

const counter = () => {
  let n = 0;
  return { calls: () => n, compute: async () => ++n };
};

test("reuses an answer within its lifetime and counts again after it", async () => {
  const c = counter();
  expect(await memoized("k", 1000, c.compute, { now: 0 })).toBe(1);
  expect(await memoized("k", 1000, c.compute, { now: 999 })).toBe(1);
  expect(await memoized("k", 1000, c.compute, { now: 1000 })).toBe(2);
});

test("callers arriving together share one computation; fresh always starts its own", async () => {
  const c = counter();
  const [a, b] = await Promise.all([memoized("k", 1000, c.compute, { now: 0 }), memoized("k", 1000, c.compute, { now: 0 })]);
  expect([a, b, c.calls()]).toEqual([1, 1, 1]);
  expect(await memoized("k", 1000, c.compute, { now: 1, fresh: true })).toBe(2);
  expect(await memoized("k", 1000, c.compute, { now: 2 })).toBe(2);
});

test("an older computation finishing late never replaces a newer answer", async () => {
  let release!: (v: string) => void;
  const slow = memoized("k", 1000, () => new Promise<string>((r) => (release = r)), { now: 0 });
  await memoized("k", 1000, async () => "new", { now: 0, fresh: true });
  release("old");
  expect(await slow).toBe("old");
  expect(await memoized("k", 1000, async () => "never", { now: 1 })).toBe("new");
});

test("a failure is not kept", async () => {
  await expect(memoized("k", 1000, () => Promise.reject(new Error("down")), { now: 0 })).rejects.toThrow("down");
  expect(await memoized("k", 1000, async () => "up", { now: 1 })).toBe("up");
});
