/** Safety badges and the Women-First filter read from one shared cache entry when the cache is on. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => Promise<unknown>, key: string[]) => async () => {
    const k = key.join("/");
    if (!stored.has(k)) stored.set(k, JSON.stringify(await fn()));
    return JSON.parse(stored.get(k)!);
  },
}));

const { createMemoryRepositories } = await import("../../repositories/memory");
const { PATHS } = await import("../../repositories/types");
const { getSafety, getSafetyMany, womenFirstIds } = await import("./verification");

const DAY = 86_400_000;
const now = Date.now();
const wf = (verifiedAt: number) => ({ femaleCaretaker: true, guard24x7: true, wellLitAccess: true, verifiedAt });

async function seeded() {
  const repos = createMemoryRepositories();
  const safety = repos.docs(PATHS.safety);
  await safety.set("p1", { healthScore: 88, healthPublished: true, womenFirst: wf(now - DAY), womenFirstUntil: now + 179 * DAY, hidden: false });
  await safety.set("p2", { healthScore: 40, healthPublished: false, womenFirst: wf(now - 200 * DAY), womenFirstUntil: now - 20 * DAY, hidden: false });
  await safety.set("p3", { healthScore: 90, healthPublished: true, womenFirst: wf(now - DAY), womenFirstUntil: now + 179 * DAY, hidden: true });
  const reads = { query: 0, get: 0, getMany: 0 };
  const docs = repos.docs.bind(repos);
  repos.docs = ((path: string) => {
    const store = docs(path);
    if (path !== PATHS.safety) return store;
    return {
      ...store,
      query: (q: Parameters<typeof store.query>[0]) => (reads.query++, store.query(q)),
      get: (id: string) => (reads.get++, store.get(id)),
      getMany: (ids: string[]) => (reads.getMany++, store.getMany(ids)),
    };
  }) as typeof repos.docs;
  return { repos, reads };
}

beforeEach(() => {
  stored.clear();
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("DATA_BACKEND", "firestore");
});
afterEach(() => vi.unstubAllEnvs());

it("serves badges, single badges and Women-First ids from one read", async () => {
  const { repos, reads } = await seeded();
  const many = await getSafetyMany(repos, ["p1", "p2", "p3", "missing"]);
  const one = await getSafety(repos, "p1");
  const women = await womenFirstIds(repos);

  expect(reads).toEqual({ query: 1, get: 0, getMany: 0 });
  expect(many.p1).toMatchObject({ healthScore: 88, womenFirst: { verified: true } });
  // Worked out at read time: an expired verification shows as expired, an unpublished score as none.
  expect(many.p2).toMatchObject({ healthScore: null, womenFirst: { verified: false } });
  expect(many.p3).toBeNull(); // hidden
  expect("missing" in many).toBe(false);
  expect(one).toEqual(many.p1);
  expect([...women]).toEqual(["p1"]);
});

it("reads Firestore directly when the shared cache is off", async () => {
  vi.stubEnv("CACHE", "off");
  const { repos, reads } = await seeded();
  await getSafetyMany(repos, ["p1"]);
  await getSafety(repos, "p1");
  await womenFirstIds(repos);
  expect(reads).toEqual({ query: 1, get: 1, getMany: 1 });
  expect(stored.size).toBe(0);
});
