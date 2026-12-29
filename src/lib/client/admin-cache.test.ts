import { expect, test } from "vitest";
import { ADMIN_FRESH_MS, ADMIN_LOADING, createAdminCache } from "./admin-cache";

/** A fetcher whose answers the test hands out one by one. */
function manual() {
  const calls: { path: string; resolve: (v: unknown) => void; reject: (e: Error) => void }[] = [];
  const fetcher = (path: string) => new Promise((resolve, reject) => calls.push({ path, resolve, reject }));
  return { calls, fetcher };
}

test("before anything loads a path reads as loading, the same object each time", () => {
  const cache = createAdminCache(async () => 1);
  expect(cache.snapshot("/x")).toBe(ADMIN_LOADING);
  expect(cache.snapshot("/x")).toBe(cache.snapshot("/x"));
});

test("requests for one path at the same time share one fetch, and watchers hear the answer", async () => {
  const { calls, fetcher } = manual();
  const cache = createAdminCache(fetcher);
  let heard = 0;
  cache.subscribe("/overview", () => heard++);
  const a = cache.revalidate("/overview");
  const b = cache.revalidate("/overview");
  expect(calls).toHaveLength(1);
  calls[0].resolve({ n: 1 });
  await Promise.all([a, b]);
  expect(cache.snapshot("/overview")).toEqual({ data: { n: 1 }, error: null, errorDetails: null, loading: false });
  expect(heard).toBeGreaterThan(0);
});

test("fresh data is reused; stale data is shown while it is fetched again", async () => {
  let now = 0;
  let n = 0;
  const cache = createAdminCache(async () => ++n, () => now);
  await cache.revalidate("/x");
  now = ADMIN_FRESH_MS - 1;
  await cache.revalidate("/x");
  expect(n).toBe(1);
  now = ADMIN_FRESH_MS;
  const again = cache.revalidate("/x");
  expect(cache.snapshot("/x")).toMatchObject({ data: 1, loading: true });
  await again;
  expect(cache.snapshot("/x")).toMatchObject({ data: 2, loading: false });
});

test("after an action everything is stale; a reload always fetches", async () => {
  let n = 0;
  const cache = createAdminCache(async () => ++n, () => 0);
  await cache.revalidate("/x");
  cache.markAllStale();
  await cache.revalidate("/x");
  expect(n).toBe(2);
  await cache.revalidate("/x", { force: true });
  expect(n).toBe(3);
});

test("a late answer to an older request never replaces a newer one", async () => {
  const { calls, fetcher } = manual();
  const cache = createAdminCache(fetcher);
  const old = cache.revalidate("/x");
  const reload = cache.revalidate("/x", { force: true });
  calls[1].resolve("new");
  await reload;
  expect(cache.snapshot("/x")).toMatchObject({ data: "new", loading: true }); // the older one is still out
  calls[0].resolve("old");
  await old;
  expect(cache.snapshot("/x")).toEqual({ data: "new", error: null, errorDetails: null, loading: false });
});

test("a failure keeps the data and says what went wrong", async () => {
  let fail = false;
  const cache = createAdminCache(async () => {
    if (fail) throw new Error("Request failed.");
    return "ok";
  });
  await cache.revalidate("/x");
  fail = true;
  await cache.revalidate("/x", { force: true });
  expect(cache.snapshot("/x")).toEqual({ data: "ok", error: "Request failed.", errorDetails: null, loading: false });
});

test("clear forgets unwatched paths and loads watched ones again", async () => {
  let n = 0;
  const cache = createAdminCache(async () => ++n);
  await cache.revalidate("/gone");
  cache.subscribe("/kept", () => {});
  await cache.revalidate("/kept");
  cache.clear();
  expect(cache.snapshot("/gone")).toBe(ADMIN_LOADING);
  expect(cache.snapshot("/kept")).toMatchObject({ data: null, loading: true });
  await new Promise((r) => setTimeout(r, 0));
  expect(cache.snapshot("/kept")).toMatchObject({ data: 3, loading: false });
});

test("refetch always asks again, and says whether the answer it holds was asked for after the call", async () => {
  const { calls, fetcher } = manual();
  const cache = createAdminCache(fetcher, () => 0);
  const first = cache.revalidate("/listing/1/edit");
  calls[0].resolve("before the save");
  await first;

  // Fresh by the clock, but an edit form must not start from it.
  const fresh = cache.refetch("/listing/1/edit");
  expect(calls).toHaveLength(2);
  expect(cache.snapshot("/listing/1/edit")).toMatchObject({ data: "before the save", loading: true });
  calls[1].resolve("after the save");
  await expect(fresh).resolves.toBe(true);
  expect(cache.snapshot("/listing/1/edit")).toMatchObject({ data: "after the save", loading: false });
});

test("refetch that fails is not an answer: the old data is kept but not vouched for", async () => {
  const { calls, fetcher } = manual();
  const cache = createAdminCache(fetcher);
  const first = cache.revalidate("/x");
  calls[0].resolve("old");
  await first;
  const failed = cache.refetch("/x");
  calls[1].reject(new Error("Couldn’t reach EasyStay."));
  await expect(failed).resolves.toBe(false);
  expect(cache.snapshot("/x")).toEqual({ data: "old", error: "Couldn’t reach EasyStay.", errorDetails: null, loading: false });
});

test("refetch overtaken by a newer answer still counts: what is held is newer than the call", async () => {
  const { calls, fetcher } = manual();
  const cache = createAdminCache(fetcher);
  const mine = cache.refetch("/x");
  const later = cache.revalidate("/x", { force: true });
  calls[1].resolve("newest");
  await later;
  calls[0].resolve("mine, late");
  await expect(mine).resolves.toBe(true);
  expect(cache.snapshot("/x").data).toBe("newest");
});

test("a refusal keeps the details the server sent with it, and the next answer clears them", async () => {
  let refuse = true;
  const cache = createAdminCache(async () => {
    if (refuse) throw Object.assign(new Error("The team added this property."), { details: { reason: "team_added" } });
    return "ok";
  });
  await cache.revalidate("/owner-buildings/b1");
  expect(cache.snapshot("/owner-buildings/b1")).toMatchObject({ error: "The team added this property.", errorDetails: { reason: "team_added" } });
  refuse = false;
  await cache.revalidate("/owner-buildings/b1", { force: true });
  expect(cache.snapshot("/owner-buildings/b1")).toMatchObject({ data: "ok", error: null, errorDetails: null });
});

test("a failure with no details reads as none", async () => {
  const cache = createAdminCache(async () => {
    throw new Error("Request failed.");
  });
  await cache.revalidate("/x");
  expect(cache.snapshot("/x").errorDetails).toBeNull();
  expect(ADMIN_LOADING.errorDetails).toBeNull();
});
