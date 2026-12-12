import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { listSaved } from "./engagement";

let repos: Repositories;
const photo = { url: "https://cdn.test/p.jpg", path: "properties/o1/p.jpg" };

beforeEach(async () => {
  seed({
    users: [makeUser("o1", true), makeUser("s1")],
    properties: [
      makeProperty({ id: "ok", ownerId: "o1", photos: [photo] }),
      makeProperty({ id: "bad", ownerId: "o1", photos: [photo], adminBlocked: true, adminBlockReason: "Fake photos" }),
    ],
  });
  repos = createMemoryRepositories();
  await repos.saved.save("s1", "ok", new Date());
  await repos.saved.save("s1", "bad", new Date());
});

test("a saved listing EasyStay blocked shows no photos", async () => {
  const items = await listSaved(repos, makeAuth("s1"));
  const bad = items.find((i) => i.property.id === "bad")!;
  expect(bad.available).toBe(false);
  expect([bad.property.coverUrl, bad.property.photos]).toEqual([null, []]);
  expect(items.find((i) => i.property.id === "ok")!.property.coverUrl).toBe(photo.url);
});
