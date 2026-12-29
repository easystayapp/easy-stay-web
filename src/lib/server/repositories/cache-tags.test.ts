import { beforeEach, expect, it, vi } from "vitest";
import { makeProperty, makeUser } from "@/test/factories";

const expired: string[][] = [];
vi.mock("../cache", async (orig) => ({
  ...(await orig<typeof import("../cache")>()),
  cacheEnabled: () => cacheOn,
  expireTags: (tags: Iterable<string>) => expired.push([...tags]),
}));
let cacheOn = true;

const { withCacheTags } = await import("./cache-tags");
const { createMemoryRepositories } = await import("./memory");
const { PATHS } = await import("./types");
const { candidatesEntry } = await import("./firestore/candidates");
const { citySpellings } = await import("@/lib/domain/content");
const { SEED_CITIES } = await import("../seed/content");

const HYD = ["listings:any", "listings:city:hyderabad"];
const PUNE = ["listings:any", "listings:city:pune"];
const inPune = { city: "Pune", locality: "Baner", address: "", geo: null };

/* The lists the website keeps, as its Firestore adapter tags them (./firestore/candidates.ts). */
const cached = {
  hyderabad: candidatesEntry(500, citySpellings("Hyderabad", SEED_CITIES)).tags,
  pune: candidatesEntry(500, citySpellings("Pune", SEED_CITIES)).tags,
  mumbai: candidatesEntry(1000, citySpellings("Mumbai", SEED_CITIES)).tags,
  everyCity: candidatesEntry(1000, []).tags,
};
/** The cached lists that the tags expired since the last look empty. */
function emptied() {
  const tags = expired.splice(0).flat();
  return Object.entries(cached).filter(([, own]) => own.some((t) => tags.includes(t))).map(([name]) => name);
}

beforeEach(() => {
  expired.length = 0;
  cacheOn = true;
});

it("with the cache off, a write reads nothing for its tags", async () => {
  cacheOn = false;
  const memory = createMemoryRepositories();
  const p = await memory.properties.create(makeProperty({ ownerId: "u1" }));
  const getPublic = vi.fn(memory.properties.getPublic);
  const repos = withCacheTags({ ...memory, properties: { ...memory.properties, getPublic } });
  await repos.properties.update(p.id, { rent: 9000 });
  await repos.properties.setSlug(p.id, "a-pg");
  await repos.docs("properties").merge("p9", { adminBlocked: true });
  await repos.batch([{ op: "merge", path: "properties", id: "p9", data: { featuredUntil: 1 } }]);
  await repos.properties.delete(p.id);
  expect(getPublic).not.toHaveBeenCalled();
  expect((await memory.docs("properties").get("p9")) as unknown).toMatchObject({ adminBlocked: true, featuredUntil: 1 });
});

it("expires a listing's tags after the website writes it", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const p = await repos.properties.create(makeProperty({ ownerId: "u1" }));
  await repos.properties.update(p.id, { title: "New title" });
  await repos.properties.delete(p.id);
  expect(expired).toEqual([
    [...HYD, `listing:${p.id}`, "owner:u1"],
    [...HYD, `listing:${p.id}`],
    [...HYD, `listing:${p.id}`],
  ]);
});

it("a change in Pune leaves Hyderabad's cached list in place", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const p = await repos.properties.create(makeProperty({ ownerId: "u1", location: inPune }));
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await repos.properties.update(p.id, { rent: 9000 });
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await repos.properties.setSlug(p.id, "baner-pg");
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await repos.properties.linkUnit(p.id, "unit1", 2);
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await repos.ratings.delete(p.id, "nobody");
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await repos.properties.delete(p.id);
  expect(emptied()).toEqual(["pune", "everyCity"]);
});

it("a listing that moves to another city expires both cities' lists", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const p = await repos.properties.create(makeProperty({ ownerId: "u1" }));
  expired.length = 0;
  await repos.properties.update(p.id, { location: inPune });
  expect(expired).toEqual([["listings:any", "listings:city:hyderabad", "listings:city:pune", `listing:${p.id}`]]);
  expect(emptied()).toEqual(["hyderabad", "pune", "everyCity"]);
});

it("a listing that is live neither before nor after is on no list: only its own page is expired", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const draft = await repos.properties.create(makeProperty({ ownerId: "u1", status: "draft" }));
  await repos.properties.update(draft.id, { title: "Still a draft" });
  await repos.properties.update(draft.id, { status: "paused" });
  expect(expired).toEqual([[`listing:${draft.id}`, "owner:u1"], [`listing:${draft.id}`], [`listing:${draft.id}`]]);
  expect(emptied()).toEqual([]);
  // Going live, and leaving, change its city's lists.
  await repos.properties.update(draft.id, { status: "active" });
  expect(emptied()).toEqual(["hyderabad", "everyCity"]);
  await repos.properties.update(draft.id, { status: "paused" });
  expect(emptied()).toEqual(["hyderabad", "everyCity"]);
  await repos.properties.delete(draft.id);
  expect(emptied()).toEqual([]);
});

it("handing an owner's listings to another account expires the lists of the cities they are in", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const a = await repos.properties.create(makeProperty({ ownerId: "fo_1", location: inPune }));
  const b = await repos.properties.create(makeProperty({ ownerId: "fo_1", status: "paused" }));
  expired.length = 0;
  await repos.properties.transferOwner("fo_1", "u2");
  expect(expired).toEqual([[...PUNE, "owner:fo_1", "owner:u2", `listing:${a.id}`, `listing:${b.id}`]]);
});

it("the tag for every list still empties them all, as a city renamed does", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  await repos.content.upsertCity({ ...SEED_CITIES[0], name: "Hyderabad (HYD)" });
  expect(expired).toEqual([["catalog", "listings"]]);
  expect(emptied()).toEqual(["hyderabad", "pune", "mumbai", "everyCity"]);
});

it("when the listing can't be read for its city, every list is expired rather than none", async () => {
  const memory = createMemoryRepositories();
  const p = await memory.properties.create(makeProperty({ ownerId: "u1" }));
  const repos = withCacheTags({ ...memory, properties: { ...memory.properties, getPublic: async () => Promise.reject(new Error("unavailable")) } });
  await repos.properties.update(p.id, { rent: 9000 });
  expect(expired).toEqual([["listings", `listing:${p.id}`]]);
  expect((await memory.properties.getPublic(p.id))?.rent).toBe(9000);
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
  // The listing as Firestore stores it (the app's field names).
  await repos.docs("properties").set("p1", { status: "ACTIVE", city: "Pune", ownerId: "u1" });
  expired.length = 0;
  // As ops/admin-listings blocks a listing.
  await repos.docs("properties").merge("p1", { adminBlocked: true, adminBlockReason: "spam" });
  await repos.docs("users").update("u1", () => ({ next: { role: "OWNER" }, result: null }));
  await repos.batch([{ op: "delete", path: "reviews", id: "r_p1_u9" }]);
  await repos.batch([{ op: "delete", path: "reviews", id: "odd" }]);
  expect(expired).toEqual([[...PUNE, "listing:p1"], ["owner:u1"], ["ratings:p1"], []]);
});

it("generic writes to a listing expire its city's lists only, whichever way they are made", async () => {
  const repos = withCacheTags(createMemoryRepositories());
  const raw = repos.docs<{ id: string } & Record<string, unknown>>("properties");
  const live = { status: "ACTIVE", city: "Pune", ownerId: "u1" };

  await raw.set("p1", live);
  expect(emptied()).toEqual(["pune", "everyCity"]);
  expect(await raw.create("p2", { ...live, city: "Mumbai Metropolitan Region (MMR)" })).toBe(true);
  expect(emptied()).toEqual(["mumbai", "everyCity"]);
  // Already there: nothing was written.
  expect(await raw.create("p2", live)).toBe(false);
  expect(emptied()).toEqual([]);

  await raw.merge("p1", { featuredUntil: 5 });
  expect(emptied()).toEqual(["pune", "everyCity"]);
  await raw.update("p1", (cur) => ({ next: { ...cur, city: "Hyderabad" }, result: null }));
  expect(emptied()).toEqual(["hyderabad", "pune", "everyCity"]);
  await repos.batch([
    { op: "merge", path: "properties", id: "p1", data: { availableBeds: 1 } },
    { op: "set", path: PATHS.audit, id: "a1", data: {} },
  ]);
  expect(emptied()).toEqual(["hyderabad", "everyCity"]);
  await repos.batch([{ op: "delete", path: "properties", id: "p2" }]);
  expect(emptied()).toEqual(["mumbai", "everyCity"]);

  // A listing that isn't live is on no list.
  await raw.merge("p1", { status: "PAUSED" });
  expect(emptied()).toEqual(["hyderabad", "everyCity"]);
  await raw.merge("p1", { adminBlocked: true });
  expect(expired).toEqual([["listing:p1"]]);
  expect(emptied()).toEqual([]);
  await raw.delete("p1");
  expect(expired).toEqual([["listing:p1"]]);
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
