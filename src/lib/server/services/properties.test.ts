import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { MANAGED_IN_APP, applyAction, getPropertyDetail, listOwnerListings } from "./properties";

const ownerAuth = makeAuth("o1");
const seekerAuth = makeAuth("s1");
let repos: Repositories;

beforeEach(() => {
  seed({
    users: [makeUser("o1", true), makeUser("s1")],
    properties: [
      makeProperty({ id: "p1", ownerId: "o1", adminBlocked: true, adminBlockReason: "Fake photos" }),
      makeProperty({ id: "p2", ownerId: "o1", unitId: "u1" }),
      makeProperty({ id: "p3", ownerId: "o1", status: "rented", adminBlocked: true, adminBlockReason: "Scam" }),
    ],
  });
  repos = createMemoryRepositories();
});

test("seeker gets not_found for a blocked listing", async () => {
  await expect(getPropertyDetail(repos, "p1", seekerAuth)).rejects.toMatchObject({ code: "not_found" });
});

test("seeker gets not_found for a blocked rented listing", async () => {
  await expect(getPropertyDetail(repos, "p3", seekerAuth)).rejects.toMatchObject({ code: "not_found" });
});

test("owner still opens their blocked listing", async () => {
  await expect(getPropertyDetail(repos, "p1", ownerAuth)).resolves.toBeTruthy();
});

test.each(["publish", "resume", "repost"])("%s refused while blocked", async (action) => {
  await expect(applyAction(repos, ownerAuth, "p1", action)).rejects.toThrow("Blocked by EasyStay: Fake photos");
});

test("a listing with a unitId stays read-only", async () => {
  await expect(applyAction(repos, ownerAuth, "p2", "pause")).rejects.toThrow(MANAGED_IN_APP);
});

test("pause still allowed while blocked", async () => {
  await expect(applyAction(repos, ownerAuth, "p1", "pause")).resolves.toMatchObject({ adminBlockReason: "Fake photos" });
});

test("owner list shows the block reason", async () => {
  const r = await listOwnerListings(repos, ownerAuth);
  expect(r.items.find((i) => i.id === "p1")?.adminBlockReason).toBe("Fake photos");
});

test("only the owner's detail view carries the block reason", async () => {
  expect((await getPropertyDetail(repos, "p1", ownerAuth)).adminBlockReason).toBe("Fake photos");
});

test("an owner can mark an EasyStay-hidden listing rented", async () => {
  seed({ properties: [makeProperty({ id: "p4", ownerId: "o1" })] });
  await repos.docs("propertySafety").set("p4", { hidden: true });
  await expect(applyAction(repos, ownerAuth, "p4", "mark_rented")).resolves.toMatchObject({ status: "rented" });
});
