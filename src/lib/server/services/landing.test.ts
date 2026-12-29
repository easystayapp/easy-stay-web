import { beforeEach, expect, test } from "vitest";
import { makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { areaLanding, cityLanding, landingIndex } from "./landing";

let repos: Repositories;

beforeEach(() => {
  seed({
    users: [makeUser("o1", true)],
    properties: [
      makeProperty({ id: "old-hyd", ownerId: "o1", publishedAt: new Date(Date.now() - 5 * 86_400_000) }),
      // More newer listings elsewhere than a landing page reads at once.
      ...Array.from({ length: 1005 }, (_, i) =>
        makeProperty({ id: `blr${i}`, ownerId: "o1", publishedAt: new Date(), location: { city: "Bengaluru", locality: "Indiranagar", address: "", geo: null } }),
      ),
    ],
  });
  repos = createMemoryRepositories();
});

test("a city's landing pages show its listings however many newer ones other cities have", async () => {
  expect((await cityLanding(repos, "hyderabad"))?.listings.map((c) => c.id)).toEqual(["old-hyd"]);
  expect((await areaLanding(repos, "hyderabad", "gachibowli"))?.listings.map((c) => c.id)).toEqual(["old-hyd"]);
  expect((await landingIndex(repos)).find((c) => c.city === "hyderabad")?.areas).toEqual(["gachibowli"]);
});

test("a landing page counts places, so a PG's rooms count once, while rents cover every room", async () => {
  const room = (n: number, rent: number) =>
    makeProperty({ id: `green-${n}`, ownerId: "o1", title: `Green PG · Room ${n}`, unitId: `u${n}`, rent, food: true, location: { city: "Hyderabad", locality: "Kondapur", address: "", geo: null } });
  seed({
    users: [makeUser("o1", true)],
    properties: [
      room(1, 6000),
      room(2, 7000),
      room(3, 9000),
      makeProperty({ id: "flat", ownerId: "o1", type: "flat", title: "Lake View Flat", rent: 20000, availableFor: "female", location: { city: "Hyderabad", locality: "Kondapur", address: "", geo: null } }),
      makeProperty({ id: "old-hyd", ownerId: "o1" }),
    ],
  });
  repos = createMemoryRepositories();

  const city = await cityLanding(repos, "hyderabad");
  expect(city?.listings).toHaveLength(3);
  expect(city?.stats).toMatchObject({ count: 3, pg: 2, flat: 1, female: 1, anyone: 2, withFood: 1, minRent: 6000, maxRent: 20000 });
  expect(city?.areas).toEqual([
    { name: "Kondapur", slug: "kondapur", count: 2 },
    { name: "Gachibowli", slug: "gachibowli", count: 1 },
  ]);

  const area = await areaLanding(repos, "hyderabad", "kondapur");
  expect(area?.stats).toMatchObject({ count: 2, pg: 1, flat: 1, withFood: 1, minRent: 6000, maxRent: 20000 });
  expect(area?.areas).toEqual([{ name: "Gachibowli", slug: "gachibowli", count: 1 }]);
});
