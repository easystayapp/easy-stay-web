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
