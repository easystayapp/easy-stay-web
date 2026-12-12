import { expect, test, vi } from "vitest";
import { ttlCache } from "./ttl-cache";

function setup(ttlMs = 30_000) {
  let at = 1_000_000;
  const cache = ttlCache<string[]>(ttlMs, () => at);
  let reads = 0;
  const load = vi.fn(async () => [`read ${++reads}`]);
  return { cache, load, wait: (ms: number) => (at += ms) };
}

test("repeated reads within the TTL share one load, by key", async () => {
  const { cache, load, wait } = setup();
  expect(await cache.get("500", load)).toEqual(["read 1"]);
  wait(29_999);
  expect(await cache.get("500", load)).toEqual(["read 1"]);
  expect(await cache.get("1000", load)).toEqual(["read 2"]); // other arguments, other entry
  expect(load).toHaveBeenCalledTimes(2);
});

test("a value as old as the TTL is never returned (a blocked listing is gone by then)", async () => {
  const { cache, load, wait } = setup();
  await cache.get("500", load);
  wait(30_000);
  expect(await cache.get("500", load)).toEqual(["read 2"]);
  expect(load).toHaveBeenCalledTimes(2);
});

test("callers arriving together wait for the same read", async () => {
  const { cache, load } = setup();
  const [a, b] = await Promise.all([cache.get("500", load), cache.get("500", load)]);
  expect(a).toBe(b);
  expect(load).toHaveBeenCalledTimes(1);
});

test("a failed read is not cached", async () => {
  const { cache, load } = setup();
  await expect(cache.get("500", async () => Promise.reject(new Error("unavailable")))).rejects.toThrow("unavailable");
  expect(await cache.get("500", load)).toEqual(["read 1"]);
});

test("clear drops everything", async () => {
  const { cache, load } = setup();
  await cache.get("500", load);
  cache.clear();
  await cache.get("500", load);
  expect(load).toHaveBeenCalledTimes(2);
});
