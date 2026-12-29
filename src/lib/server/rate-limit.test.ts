import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRepositories } from "./repositories/memory";
import { PATHS, type Repositories } from "./repositories/types";
import { enforceLimit, limit } from "./rate-limit";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 2026-12-29 10:00 IST. */
const T0 = Date.parse("2026-12-29T10:00:00+05:30");
let repos: Repositories;

beforeEach(() => {
  repos = createMemoryRepositories();
});

describe("limit", () => {
  it("allows up to max in a window, then refuses without counting further", async () => {
    for (let i = 0; i < 3; i++) expect(await limit(repos, "k:u1", 3, HOUR, T0 + i)).toMatchObject({ ok: true, remaining: 2 - i });
    expect(await limit(repos, "k:u1", 3, HOUR, T0 + 10)).toMatchObject({ ok: false, remaining: 0 });
    expect(await limit(repos, "k:u1", 3, HOUR, T0 + 20)).toMatchObject({ ok: false, remaining: 0 });
    expect((await repos.docs<{ id: string; count: number }>(PATHS.rateLimits).get("k:u1"))?.count).toBe(3);
  });

  it("counts each key on its own", async () => {
    expect((await limit(repos, "k:u1", 1, HOUR, T0)).ok).toBe(true);
    expect((await limit(repos, "k:u1", 1, HOUR, T0)).ok).toBe(false);
    expect((await limit(repos, "k:u2", 1, HOUR, T0)).ok).toBe(true);
    expect((await limit(repos, "other:u1", 1, HOUR, T0)).ok).toBe(true);
  });

  it("starts again in the next window, and says when", async () => {
    const first = await limit(repos, "k:u1", 1, HOUR, T0 + 59 * 60_000);
    expect(first).toEqual({ ok: true, remaining: 0, resetAt: T0 + HOUR });
    expect((await limit(repos, "k:u1", 1, HOUR, T0 + HOUR - 1)).ok).toBe(false);
    expect(await limit(repos, "k:u1", 1, HOUR, T0 + HOUR)).toEqual({ ok: true, remaining: 0, resetAt: T0 + 2 * HOUR });
  });

  it("a day's window is the IST calendar day", async () => {
    const late = Date.parse("2026-12-29T23:59:00+05:30");
    const midnight = Date.parse("2026-12-30T00:00:00+05:30");
    expect(await limit(repos, "d:u1", 1, DAY, late)).toEqual({ ok: true, remaining: 0, resetAt: midnight });
    expect((await limit(repos, "d:u1", 1, DAY, midnight - 1)).ok).toBe(false);
    expect((await limit(repos, "d:u1", 1, DAY, midnight)).ok).toBe(true);
  });

  it("holds under requests made at the same moment", async () => {
    const all = await Promise.all(Array.from({ length: 10 }, () => limit(repos, "k:u1", 4, HOUR, T0)));
    expect(all.filter((r) => r.ok)).toHaveLength(4);
  });

  it("keeps the key a valid document id", async () => {
    expect((await limit(repos, "k:a/b c", 1, HOUR, T0)).ok).toBe(true);
    expect((await limit(repos, "k:a/b c", 1, HOUR, T0)).ok).toBe(false);
    expect(await repos.docs<{ id: string }>(PATHS.rateLimits).get("k:a-b-c")).toBeTruthy();
  });

  it("works on a store with no transactional update (get, then merge)", async () => {
    const plain: Repositories = { ...repos, docs: (path) => ({ ...repos.docs(path), update: undefined }) as never };
    expect((await limit(plain, "k:u1", 2, HOUR, T0)).ok).toBe(true);
    expect((await limit(plain, "k:u1", 2, HOUR, T0)).ok).toBe(true);
    expect((await limit(plain, "k:u1", 2, HOUR, T0)).ok).toBe(false);
    expect((await limit(plain, "k:u1", 2, HOUR, T0 + HOUR)).ok).toBe(true);
  });
});

describe("enforceLimit", () => {
  it("refuses with the given message once the limit is reached", async () => {
    await enforceLimit(repos, "k:u1", 1, HOUR, "Slow down.");
    await expect(enforceLimit(repos, "k:u1", 1, HOUR, "Slow down.")).rejects.toMatchObject({ code: "not_eligible", message: "Slow down." });
  });

  it("lets the request through when the counter can't be read", async () => {
    const broken: Repositories = {
      ...repos,
      docs: () => {
        throw new Error("down");
      },
    };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(enforceLimit(broken, "k:u1", 1, HOUR, "Slow down.")).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
