import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { audit } from "./guard";
import { setHealthScore } from "./verification";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const entry = { actorId: "a1", action: "listing.hide", targetType: "property", targetId: "p1", before: "active", after: "hidden", note: "Fake photos" };
let repos: Repositories;
let lost: ReturnType<typeof vi.spyOn>;
const logged = async () => repos.docs<Raw>("auditLog").query({ limit: 20 });

/** The same store, where writing an audit entry fails the first `times` times. */
function failing(times: number): { repos: Repositories; tries: () => number } {
  let tries = 0;
  const real = repos.docs.bind(repos);
  const docs = (<T extends { id: string }>(path: string) => {
    const store = real<T>(path);
    if (path !== "auditLog") return store;
    return {
      ...store,
      set: async (id: string, data: Omit<T, "id">) => {
        if (++tries <= times) throw new Error("deadline exceeded");
        return store.set(id, data);
      },
    };
  }) as Repositories["docs"];
  return { repos: { ...repos, docs }, tries: () => tries };
}

beforeEach(() => {
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1" })] });
  repos = createMemoryRepositories();
  lost = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  lost.mockRestore();
});

test("an audit write that fails once is tried again and saved", async () => {
  const f = failing(1);
  await audit(f.repos, entry);
  expect(f.tries()).toBe(2);
  expect(await logged()).toMatchObject([entry]);
  expect(lost).not.toHaveBeenCalled();
});

test("an audit entry that can't be written is logged whole, and the change it records still succeeds", async () => {
  const f = failing(Infinity);
  await expect(audit(f.repos, entry)).resolves.toBeUndefined();
  expect(f.tries()).toBe(2);
  expect(await logged()).toEqual([]);
  expect(lost).toHaveBeenCalledTimes(1);
  const line = String(lost.mock.calls[0][0]);
  expect(line.startsWith("[audit-lost] ")).toBe(true);
  expect(JSON.parse(line.slice("[audit-lost] ".length))).toMatchObject({ ...entry, id: expect.any(String), at: expect.any(Number), error: "deadline exceeded" });

  // An admin's change is not answered with an error for a change that did happen.
  await expect(setHealthScore(f.repos, admin, "p1", { score: 70, publish: true })).resolves.toEqual({ ok: true });
  expect(await repos.docs<Raw>("propertySafety").get("p1")).toMatchObject({ healthScore: 70, healthPublished: true });
  expect(String(lost.mock.calls[1][0])).toContain('"action":"health_score.set"');
});
