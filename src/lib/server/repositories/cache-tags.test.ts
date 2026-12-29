import { beforeEach, expect, it, vi } from "vitest";
import { makeProperty, makeUser } from "@/test/factories";

const expired: string[][] = [];
vi.mock("../cache", async (orig) => ({
  ...(await orig<typeof import("../cache")>()),
  expireTags: (tags: Iterable<string>) => expired.push([...tags]),
}));

const { withCacheTags } = await import("./cache-tags");
const { createMemoryRepositories } = await import("./memory");
const { PATHS } = await import("./types");

beforeEach(() => {
  expired.length = 0;
});

it("expires a listing's tags after the website writes it", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const p = await repos.properties.create(makeProperty({ ownerId: "u1" }));
  await repos.properties.update(p.id, { title: "New title" });
  await repos.properties.delete(p.id);
  expect(expired).toEqual([
    ["listings", `listing:${p.id}`, "owner:u1"],
    ["listings", `listing:${p.id}`],
    ["listings", `listing:${p.id}`],
  ]);
});

it("expires an owner, a listing's ratings, safety facts and the catalog", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  await repos.users.createIfMissing(makeUser("u1", true));
  await repos.users.update("u1", { displayName: "Asha" });
  await repos.docs(PATHS.safety).merge("p1", { hidden: true });
  await repos.batch([{ op: "merge", path: PATHS.safety, id: "p2", data: { hidden: false } }]);
  await repos.content.putDoc("welcome", { roles: [] });
  expect(expired).toEqual([["owner:u1"], ["listing:p1", "safety"], ["listing:p2", "safety"], ["catalog"]]);
});

it("expires tags for generic writes to listings, users and reviews (admin tools)", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  // As ops/admin-listings blocks a listing.
  await repos.docs("properties").merge("p1", { adminBlocked: true, adminBlockReason: "spam" });
  await repos.docs("users").update("u1", () => ({ next: { role: "OWNER" }, result: null }));
  await repos.batch([{ op: "delete", path: "reviews", id: "r_p1_u9" }]);
  await repos.batch([{ op: "delete", path: "reviews", id: "odd" }]);
  expect(expired).toEqual([["listings", "listing:p1"], ["owner:u1"], ["ratings:p1"], []]);
});

it("leaves writes nothing cached depends on alone", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  await repos.users.createIfMissing(makeUser("u2"));
  await repos.saved.save("u2", "p1", new Date());
  await repos.docs(PATHS.enquiries).set("e1", {});
  await repos.batch([{ op: "set", path: PATHS.audit, id: "a1", data: {} }]);
  expect(expired.flat()).toEqual([]);
});

it("does not expire anything when the write fails", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  await expect(repos.properties.update("missing", { title: "x" })).rejects.toThrow();
  expect(expired).toEqual([]);
});

it("expires nothing when a listing past its date is marked expired: no visitor sees a change", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const p = await repos.properties.create(makeProperty({ ownerId: "u1", expiresAt: new Date(Date.now() - 1000) }));
  expired.length = 0;
  expect(await repos.properties.expireIfDue(p.id, new Date())).toBe(true);
  expect((await repos.properties.getPublic(p.id))?.status).toBe("expired");
  expect(expired).toEqual([]);
});
