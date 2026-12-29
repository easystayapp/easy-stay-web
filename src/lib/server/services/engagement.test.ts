import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import { PATHS, type Repositories } from "@/lib/server/repositories/types";
import { emptySummary } from "@/lib/domain/rating";
import { CONTACTS_PER_DAY, contactOwner, getMyRating, listRatings, listSaved, saveProperty, upsertRating } from "./engagement";
import { sendEvent } from "./events";

vi.mock("./events", async (original) => ({ ...(await original<typeof import("./events")>()), sendEvent: vi.fn() }));

let repos: Repositories;
const photo = { url: "https://cdn.test/p.jpg", path: "properties/o1/p.jpg" };

beforeEach(async () => {
  vi.mocked(sendEvent).mockClear();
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

/* -------------------------------------------------------------- who may rate */

const scores = { property: 4, owner: 5, environment: 3, value: 4 };
const input = { relation: "living" as const, scores, review: "Clean rooms" };

/** A listing that follows room u1 of building b1, where t1 is (or was) a linked tenant. */
async function managedListing() {
  seed({ users: [makeUser("t1"), makeUser("x1")], properties: [makeProperty({ id: "room", ownerId: "o1", unitId: "u1" })] });
  await repos.docs<{ id: string }>("units").set("u1", { ownerId: "o1", buildingId: "b1" });
  await repos.docs<{ id: string }>("buildings").set("b1", { ownerId: "o1", tenantUids: ["t1"] });
}

test("a tenant linked to the listing's building may rate without contacting the owner", async () => {
  await managedListing();
  expect(await getMyRating(repos, makeAuth("t1"), "room")).toMatchObject({ eligible: true, reason: null, basis: "tenant" });
  const saved = await upsertRating(repos, makeAuth("t1"), "room", input);
  expect(saved.rating).toMatchObject({ relation: "living", combined: 4, review: "Clean rooms", verified: false });
  expect((await listRatings(repos, "room")).items).toHaveLength(1);
});

test("a stranger can't rate: not a tenant of that building and never contacted the owner", async () => {
  await managedListing();
  expect(await getMyRating(repos, makeAuth("x1"), "room")).toMatchObject({ eligible: false, basis: null });
  await expect(upsertRating(repos, makeAuth("x1"), "room", input)).rejects.toMatchObject({ code: "not_eligible" });
  // A tenant of some other building, or of a listing with no room behind it, is a stranger too.
  await repos.docs<{ id: string }>("buildings").set("b2", { ownerId: "o1", tenantUids: ["x1"] });
  await expect(upsertRating(repos, makeAuth("x1"), "room", input)).rejects.toMatchObject({ code: "not_eligible" });
  await expect(upsertRating(repos, makeAuth("t1"), "ok", input)).rejects.toMatchObject({ code: "not_eligible" });
  expect((await listRatings(repos, "room")).items).toHaveLength(0);
});

test("someone who contacted the owner may still rate (no tenancy needed)", async () => {
  await contactOwner(repos, makeAuth("s1"), "ok", "call");
  expect(await getMyRating(repos, makeAuth("s1"), "ok")).toMatchObject({ eligible: true, basis: "contact" });
  await expect(upsertRating(repos, makeAuth("s1"), "ok", { ...input, relation: "visited" })).resolves.toMatchObject({ eligible: true });
});

test("the owner can't rate their own listing, tenant list or not", async () => {
  await managedListing();
  await repos.docs<{ id: string }>("buildings").set("b1", { ownerId: "o1", tenantUids: ["t1", "o1"] });
  await expect(upsertRating(repos, makeAuth("o1"), "room", input)).rejects.toMatchObject({ code: "not_eligible" });
});

/* ---------------------------------------------------------- verified tenant */

test("ratings carry the Worker's verified flag, and a verified tenant counts double in the average", async () => {
  await managedListing();
  seed({ users: [makeUser("s2")] });
  await upsertRating(repos, makeAuth("t1"), "room", { ...input, scores: { property: 5, owner: 5, environment: 5, value: 5 } });
  await contactOwner(repos, makeAuth("s2"), "room", "call");
  await upsertRating(repos, makeAuth("s2"), "room", { ...input, relation: "visited", scores: { property: 2, owner: 2, environment: 2, value: 2 } });
  expect((await listRatings(repos, "room")).average).toBe(3.5);

  // What the Worker does after checking the stay (a month or more, rent paid).
  memoryStore().ratings.get("room_t1")!.verified = true;
  await repos.properties.refreshRatingSummary("room");
  const after = await listRatings(repos, "room");
  expect(after.items.map((r) => [r.authorName, r.verified])).toEqual(expect.arrayContaining([["Asha", true]]));
  expect(after.items.filter((r) => r.verified)).toHaveLength(1);
  expect([after.count, after.average, after.factors.owner]).toEqual([2, 4, 4]);
});

test("saving a rating again never keeps or sets verified", async () => {
  await managedListing();
  await upsertRating(repos, makeAuth("t1"), "room", input);
  memoryStore().ratings.get("room_t1")!.verified = true;
  const again = await upsertRating(repos, makeAuth("t1"), "room", { ...input, verified: true } as typeof input);
  expect(again.rating?.verified).toBe(false);
});

/* ------------------------------------------- before the Worker has counted */

test("a rating counts as soon as it is saved, even before the Worker refreshes the listing's stars", async () => {
  await managedListing();
  await upsertRating(repos, makeAuth("t1"), "room", input);
  // Live, the Worker writes `properties.rating` after the "rating" event; until then it is stale.
  memoryStore().properties.get("room")!.ratingSummary = emptySummary();
  const r = await listRatings(repos, "room");
  expect([r.items.length, r.count, r.average, r.factors.owner]).toEqual([1, 1, 4, 5]);
});

test("the Worker's summary wins once it has caught up (it weighs verified tenants)", async () => {
  await managedListing();
  await upsertRating(repos, makeAuth("t1"), "room", input);
  memoryStore().properties.get("room")!.ratingSummary = { ...emptySummary(), count: 1, average: 4.5 };
  expect((await listRatings(repos, "room")).average).toBe(4.5);
});

/* ------------------------------------------------------------ contact reveal */

test("the listing's number is used when the owner's settings hold an empty one", async () => {
  const owner = makeUser("o3", true);
  owner.owner!.contactPhone = "";
  seed({ users: [owner], properties: [makeProperty({ id: "blank", ownerId: "o3", contact: { phone: "+919000000001", whatsapp: null, method: "both" } })] });
  const info = await contactOwner(repos, makeAuth("s1"), "blank", "call");
  expect([info.phone, info.telUrl, info.whatsapp]).toEqual(["+919000000001", "tel:+919000000001", "+919000000001"]);
});

test("a suspended account can't reveal a number", async () => {
  seed({ users: [makeUser("banned1")] });
  await repos.docs(PATHS.userMeta).set("banned1", { banned: true });
  await expect(contactOwner(repos, makeAuth("banned1"), "ok", "call")).rejects.toMatchObject({ code: "forbidden" });
  expect(await repos.contacts.get("ok", "banned1")).toBeNull();
});

test("a listing EasyStay hid gives no number, and can't be newly contacted", async () => {
  await repos.docs(PATHS.safety).set("ok", { hidden: true });
  await expect(contactOwner(repos, makeAuth("s1"), "ok", "call")).rejects.toMatchObject({ code: "not_found" });
  expect(await repos.contacts.get("ok", "s1")).toBeNull();
  expect(sendEvent).not.toHaveBeenCalled();
});

test("the owner hears of an enquiry once per person, however often the number is opened", async () => {
  const auth = makeAuth("s1");
  await contactOwner(repos, auth, "ok", "call");
  await contactOwner(repos, auth, "ok", "whatsapp");
  await contactOwner(repos, auth, "ok", "call");
  expect(vi.mocked(sendEvent).mock.calls.map((c) => c[1])).toEqual([{ type: "contact", id: "ok" }]);
  // The owner opening their own listing's number is no enquiry.
  await contactOwner(repos, makeAuth("o1"), "ok", "call");
  expect(sendEvent).toHaveBeenCalledTimes(1);
});

test("a person may contact a set number of new owners a day; ones already contacted stay open", async () => {
  const auth = makeAuth("s1");
  seed({ properties: Array.from({ length: CONTACTS_PER_DAY + 1 }, (_, i) => makeProperty({ id: `n${i}`, ownerId: "o1" })) });
  for (let i = 0; i < CONTACTS_PER_DAY; i++) await contactOwner(repos, auth, `n${i}`, "call");
  await expect(contactOwner(repos, auth, `n${CONTACTS_PER_DAY}`, "call")).rejects.toMatchObject({
    code: "not_eligible",
    message: "You've contacted a lot of owners today. Try again tomorrow.",
  });
  expect(await repos.contacts.get(`n${CONTACTS_PER_DAY}`, "s1")).toBeNull();
  expect(sendEvent).toHaveBeenCalledTimes(CONTACTS_PER_DAY);
  // A number already revealed today is no new contact.
  await expect(contactOwner(repos, auth, "n0", "whatsapp")).resolves.toMatchObject({ channel: "whatsapp" });
  // Someone else has their own count.
  seed({ users: [makeUser("s5")] });
  await expect(contactOwner(repos, makeAuth("s5"), `n${CONTACTS_PER_DAY}`, "call")).resolves.toBeTruthy();
});

/* ------------------------------------------------- reads without the contact */

test("saving, rating reads and the ratings list never load the listing's private contact", async () => {
  const get = vi.spyOn(repos.properties, "get");
  await saveProperty(repos, makeAuth("s1"), "ok");
  await getMyRating(repos, makeAuth("s1"), "ok");
  await listRatings(repos, "ok");
  expect(get).not.toHaveBeenCalled();
  await expect(saveProperty(repos, makeAuth("s1"), "nope")).rejects.toMatchObject({ code: "not_found" });
});
