import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { updateOwnerSettings } from "./users";

const ownerAuth = makeAuth("o1");
let repos: Repositories;

beforeEach(() => {
  seed({
    users: [makeUser("o1", true), makeUser("o2", true)],
    properties: [
      makeProperty({ id: "p1", ownerId: "o1" }),
      makeProperty({ id: "p2", ownerId: "o1", visitSlots: ["8-10"] }),
      makeProperty({ id: "p3", ownerId: "o2" }),
    ],
  });
  repos = createMemoryRepositories();
});

test("visit times are saved in day order and copied onto every listing of the owner", async () => {
  const me = await updateOwnerSettings(repos, ownerAuth, { visitSlots: ["16-18", "10-12"] });
  expect(me.owner?.visitSlots).toEqual(["10-12", "16-18"]);
  expect((await repos.properties.get("p1"))?.visitSlots).toEqual(["10-12", "16-18"]);
  expect((await repos.properties.get("p2"))?.visitSlots).toEqual(["10-12", "16-18"]);
  expect((await repos.properties.get("p3"))?.visitSlots).toBeUndefined();
});

test("clearing visit times clears them on the listings (they then take any time)", async () => {
  await updateOwnerSettings(repos, ownerAuth, { visitSlots: [] });
  expect((await repos.properties.get("p2"))?.visitSlots).toEqual([]);
});

test("an unknown visit time is refused and nothing changes", async () => {
  await expect(updateOwnerSettings(repos, ownerAuth, { visitSlots: ["10-12", "9-11"] })).rejects.toMatchObject({ code: "invalid_input" });
  expect((await repos.properties.get("p2"))?.visitSlots).toEqual(["8-10"]);
});

test("saving other settings leaves the listings' visit times alone", async () => {
  await updateOwnerSettings(repos, ownerAuth, { greeting: "Hi" });
  expect((await repos.properties.get("p2"))?.visitSlots).toEqual(["8-10"]);
});
