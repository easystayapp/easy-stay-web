import { expect, test } from "vitest";
import { makeProperty, seed } from "@/test/factories";
import { emptyFilters } from "@/lib/domain/search";
import { createMemoryRepositories } from ".";

const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000);
const inCity = (id: string, city: string, daysAgo: number) =>
  makeProperty({ id, publishedAt: at(daysAgo), location: { city, locality: "Centre", address: "", geo: null } });

test("findCandidates keeps to the given spellings of a city, exactly as written, and counts the limit within them", async () => {
  seed({ properties: [inCity("pune-old", "Pune", 9), inCity("pune-lower", "pune", 8), inCity("blr1", "Bengaluru", 1), inCity("blr2", "Bengaluru", 2), inCity("paused", "Pune", 0)] });
  const repos = createMemoryRepositories();
  await repos.properties.update("paused", { status: "paused" });
  const ids = async (limit: number, spellings?: string[]) => (await repos.properties.findCandidates(emptyFilters(""), limit, spellings)).map((p) => p.id);

  expect(await ids(2, ["Pune", "pune", "PUNE"])).toEqual(["pune-lower", "pune-old"]);
  expect(await ids(1, ["Pune", "pune", "PUNE"])).toEqual(["pune-lower"]);
  // Exactly as written: a spelling that isn't given isn't matched.
  expect(await ids(5, ["Pune"])).toEqual(["pune-old"]);
});

test("findCandidates with no spellings reads every city's newest", async () => {
  seed({ properties: [inCity("pune-old", "Pune", 9), inCity("blr1", "Bengaluru", 1), inCity("blr2", "Bengaluru", 2)] });
  const repos = createMemoryRepositories();
  const find = (limit: number, spellings?: string[]) => repos.properties.findCandidates(emptyFilters("Pune"), limit, spellings);
  expect((await find(2)).map((p) => p.id)).toEqual(["blr1", "blr2"]);
  expect((await find(5, [])).map((p) => p.id)).toEqual(["blr1", "blr2", "pune-old"]);
});
