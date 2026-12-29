import { beforeEach, expect, test, vi } from "vitest";
import type { Query } from "firebase-admin/firestore";
import { CANDIDATES_REVALIDATE_S, candidatesEntry, readCandidates } from "./candidates";
import { _resetWarned } from "./index-fallback";

/** Stands in for the `properties` collection: records each query, and refuses the ones `noIndex` names. */
function fakeCollection(noIndex: (steps: string[]) => boolean = () => false) {
  const asked: string[][] = [];
  const query = (steps: string[]): Query =>
    ({
      where: (field: string, op: string, value: unknown) => query([...steps, `${field} ${op} ${JSON.stringify(value)}`]),
      orderBy: (field: string, dir: string) => query([...steps, `by ${field} ${dir}`]),
      limit: (n: number) => query([...steps, `limit ${n}`]),
      get: async () => {
        asked.push(steps);
        if (noIndex(steps)) throw Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index."), { code: 9 });
        return { docs: [] };
      },
    }) as unknown as Query;
  return { props: query([]), asked };
}

beforeEach(() => _resetWarned());

test("a city's listings are asked for by its spellings, live ones only, newest first", async () => {
  const { props, asked } = fakeCollection();
  await readCandidates(props, 500, ["Pune", "pune", "PUNE"]);
  expect(asked).toEqual([['status == "ACTIVE"', 'city in ["Pune","pune","PUNE"]', "by publishedAt desc", "limit 500"]]);
});

test("with no city the newest live listings of every city are read, as before", async () => {
  const { props, asked } = fakeCollection();
  await readCandidates(props, 5000, []);
  expect(asked).toEqual([['status == "ACTIVE"', "by publishedAt desc", "limit 5000"]]);
});

test("until the city index is built, the read of every city answers instead, and says so once", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { props, asked } = fakeCollection((steps) => steps.some((s) => s.startsWith("city in")));
  await readCandidates(props, 500, ["Pune"]);
  await readCandidates(props, 500, ["Pune"]);
  expect(asked.map((s) => s.length)).toEqual([4, 3, 4, 3]);
  expect(asked[1]).toEqual(['status == "ACTIVE"', "by publishedAt desc", "limit 500"]);
  expect(warn).toHaveBeenCalledTimes(1);
});

test("any other failure of the city read is not hidden", async () => {
  const props = { where: () => ({ where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => Promise.reject(new Error("unavailable")) }) }) }), orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) }) } as unknown as Query;
  await expect(readCandidates(props, 500, ["Pune"])).rejects.toThrow("unavailable");
});

test("Firestore takes 30 spellings at most", async () => {
  const { props, asked } = fakeCollection();
  await readCandidates(props, 10, Array.from({ length: 40 }, (_, i) => `c${i}`));
  expect(JSON.parse(asked[0][1].replace("city in ", ""))).toHaveLength(30);
});

test("a city's cached list is kept apart from other cities' and tagged with each spelling's tag", () => {
  const pune = candidatesEntry(500, ["Pune", "pune", "PUNE"]);
  const mumbai = candidatesEntry(500, ["Mumbai Metropolitan Region (MMR)", "Mumbai", "mumbai"]);
  expect(pune.key).not.toEqual(mumbai.key);
  expect(pune.key).not.toEqual(candidatesEntry(1000, ["Pune", "pune", "PUNE"]).key);
  // `listings` is on every list: expiring it still empties them all.
  expect(pune.tags).toEqual(["listings", "listings:city:pune"]);
  expect(mumbai.tags).toEqual(["listings", "listings:city:mumbai-metropolitan-region-mmr", "listings:city:mumbai"]);
});

test("a lost invalidation heals in five minutes: no list is kept longer, or handed back older", () => {
  expect(CANDIDATES_REVALIDATE_S).toBe(300);
  for (const entry of [candidatesEntry(500, ["Pune"]), candidatesEntry(1000, [])]) {
    expect(entry).toMatchObject({ revalidate: 300, neverStale: true });
  }
});

test("a list of every city is expired with any listing, by a tag of its own", () => {
  expect(candidatesEntry(1000, []).tags).toEqual(["listings", "listings:any"]);
  expect(candidatesEntry(1000, []).key).not.toEqual(candidatesEntry(1000, ["Pune"]).key);
});
