import { beforeEach, expect, test, vi } from "vitest";
import { makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { getPropertyDetail } from "./properties";

/** A shared cache no invalidation reaches: every entry stays as it was first read. */
const kept = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../cache", async (original) => ({
  ...(await original<typeof import("../cache")>()),
  cachedRead: async (o: { key: string[] }, load: () => Promise<unknown>) => {
    const k = o.key.join("/");
    if (!kept.has(k)) kept.set(k, await load());
    return kept.get(k);
  },
}));

let repos: Repositories;
beforeEach(() => {
  kept.clear();
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", status: "paused" })] });
  repos = createMemoryRepositories();
});

test("a listing put back online opens at once, though the shared copy still says paused", async () => {
  await expect(getPropertyDetail(repos, "p1", null)).rejects.toMatchObject({ code: "not_found" });
  await repos.properties.update("p1", { status: "active" });
  expect(await getPropertyDetail(repos, "p1", null)).toMatchObject({ id: "p1", status: "active" });
});

test("a listing added after someone tried its link opens too", async () => {
  await expect(getPropertyDetail(repos, "p2", null)).rejects.toMatchObject({ code: "not_found" });
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p2", ownerId: "o1" })] });
  expect(await getPropertyDetail(repos, "p2", null)).toMatchObject({ id: "p2" });
});

test("one that really is off stays closed", async () => {
  for (let i = 0; i < 2; i++) await expect(getPropertyDetail(repos, "p1", null)).rejects.toMatchObject({ code: "not_found" });
});
