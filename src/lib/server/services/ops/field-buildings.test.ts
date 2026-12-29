import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeUser } from "@/test/factories";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import { getFileStorage } from "@/lib/server/repositories";
import type { Repositories } from "@/lib/server/repositories/types";
import { emptyFilters } from "@/lib/domain/search";
import { getPropertyDetail, searchProperties } from "../properties";
import { createFieldOwner, deleteFieldOwner, fieldDashboard, fieldOwnerDetail, handoverFieldOwner, updateFieldListing } from "./field";
import { moderateListing } from "./verification";
import {
  addFieldRooms,
  createFieldBuilding,
  deleteFieldBuilding,
  deleteFieldFloor,
  deleteFieldRoom,
  getFieldBuilding,
  repostFieldRooms,
  updateFieldBuilding,
  updateFieldRoom,
  verifyFieldBuilding,
} from "./field-buildings";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
let repos: Repositories;

const photo = (ownerId: string, n: number) => getFileStorage().upload(`properties/${ownerId}/b${n}.jpg`, new Uint8Array([1]), "image/jpeg");
async function details(ownerId: string, over: Record<string, unknown> = {}) {
  return {
    title: "Sri Sai Mens PG", city: "Hyderabad", locality: "Madhapur", address: "Plot 12, Road 3", geo: null,
    photos: [await photo(ownerId, 1), await photo(ownerId, 2), await photo(ownerId, 3)],
    availableFor: "male", furnishing: null, food: true, amenities: ["wifi"], electricity: null, description: "",
    ...over,
  };
}
const owner = () => createFieldOwner(repos, admin, { name: "Ramesh Rao", phone: "98765 43210" });
async function pg() {
  const o = await owner();
  const d = await createFieldBuilding(repos, admin, { ownerId: o.id, kind: "PG", input: await details(o.id) });
  return { o, id: d.building.id };
}
const rooms = (d: Awaited<ReturnType<typeof getFieldBuilding>>) => d.floors.flatMap((f) => f.rooms);

beforeEach(() => {
  repos = createMemoryRepositories();
});

test("only the team registers properties, and a property needs its details and photos", async () => {
  const o = await owner();
  await expect(createFieldBuilding(repos, makeAuth("x1"), {})).rejects.toThrow("Admin access required.");
  await expect(createFieldBuilding(repos, admin, { ownerId: o.id, kind: "VILLA", input: await details(o.id) })).rejects.toThrow("Choose a PG");
  await expect(createFieldBuilding(repos, admin, { ownerId: o.id, kind: "PG", input: await details(o.id, { photos: [] }) })).rejects.toMatchObject({ details: { photos: expect.any(String) } });
});

test("a property is saved as the app stores it, and rooms with free beds go online under its name", async () => {
  const { o, id } = await pg();
  const stored = (await repos.docs<Raw>("buildings").get(id))!;
  expect(stored).toMatchObject({ ownerId: o.id, name: "Sri Sai Mens PG", kind: "PG", gender: "MALE" });

  // Three 2-sharing rooms on floor 1, one bed free in each; one full 3-sharing room on floor 2.
  await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 3, type: "pg", sharing: "2_sharing", rent: 7000, deposit: 5000, freeBeds: 1, verified: true, verifiedNote: "Visited" });
  const d = await addFieldRooms(repos, admin, id, { floor: 2, first: "201", count: 1, type: "pg", sharing: "3_sharing", rent: 6000, freeBeds: 0 });
  expect(d.building).toMatchObject({ rooms: 4, beds: 9, freeBeds: 3, onlineRooms: 3, verified: true, handedOver: false });
  expect(d.floors.map((f) => [f.floor, f.rooms.map((r) => r.number)])).toEqual([[1, ["101", "102", "103"]], [2, ["201"]]]);
  expect(d.floors[1].rooms[0]).toMatchObject({ beds: 3, freeBeds: 0, listing: null });
  // The property's own link, without a room in it.
  expect(d.link).toMatchObject({ title: "Sri Sai Mens PG", rent: 7000, slug: "sri-sai-mens-pg-madhapur-hyderabad" });

  const r101 = d.floors[0].rooms[0];
  const listing = (await repos.properties.get(r101.listing!.id))!;
  expect(listing).toMatchObject({ ownerId: o.id, title: "Sri Sai Mens PG · Room 101", unitId: r101.id, availableBeds: 1, rent: 7000, status: "active", contact: { phone: "+919876543210" } });
  expect((await repos.docs<Raw>("units").get(r101.id))!).toMatchObject({ buildingId: id, ownerId: o.id, listingId: listing.id });

  // Seekers: one card for the property, and its rooms floor by floor on the page.
  const found = await searchProperties(repos, emptyFilters("Hyderabad"));
  expect(found.items.filter((c) => c.title === "Sri Sai Mens PG")).toHaveLength(1);
  const page = await getPropertyDetail(repos, listing.id, null);
  expect(page.floors.map((f) => f.rooms.length)).toEqual([3, 1]);
  expect(page.safety?.verified).toBe(true);

  // The team's lists count it once, with its rooms, and not as loose listings.
  const dash = await fieldDashboard(repos, admin);
  expect(dash.listings).toHaveLength(0);
  expect(dash.buildings).toMatchObject([{ id, rooms: 4, onlineRooms: 3 }]);
});

test("room numbers are unique, and a room's own listing can't be edited apart from its property", async () => {
  const { o, id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 0, first: "G1", count: 2, type: "pg", sharing: "1_sharing", rent: 9000 });
  expect(rooms(d).map((r) => r.number)).toEqual(["G1", "G2"]);
  await expect(addFieldRooms(repos, admin, id, { floor: 1, first: "G2", count: 1, type: "pg", sharing: "1_sharing", rent: 9000 })).rejects.toThrow("Room G2 is already");
  await expect(addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 1, type: "flat", sharing: "1bhk", rent: 9000 })).rejects.toThrow("kind of room");
  await expect(addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 1, type: "pg", sharing: "2_sharing", rent: 0 })).rejects.toThrow("monthly rent");
  await expect(updateFieldListing(repos, admin, rooms(d)[0].listing!.id, { input: { ...(await details(o.id)), type: "pg", sharing: "1_sharing", rent: 1 } })).rejects.toThrow("room of a property");
});

test("editing a room changes its listing; no free bed takes it offline and a free bed brings it back", async () => {
  const { id } = await pg();
  const r = rooms(await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 1, type: "pg", sharing: "2_sharing", rent: 7000 }))[0];
  expect(r).toMatchObject({ beds: 2, freeBeds: 2 });

  let d = await updateFieldRoom(repos, admin, r.id, { number: "101A", sharing: "3_sharing", rent: 6500, deposit: 3000, freeBeds: 1 });
  expect(rooms(d)[0]).toMatchObject({ number: "101A", sharing: "3_sharing", beds: 3, freeBeds: 1, rent: 6500, deposit: 3000 });
  expect((await repos.properties.get(r.listing!.id))!).toMatchObject({ title: "Sri Sai Mens PG · Room 101A", sharing: "3_sharing", rent: 6500, availableBeds: 1, status: "active" });

  d = await updateFieldRoom(repos, admin, r.id, { freeBeds: 0 });
  expect(rooms(d)[0].listing!.status).toBe("paused");
  expect(d.building.onlineRooms).toBe(0);
  expect(d.link).toBeNull();

  d = await updateFieldRoom(repos, admin, r.id, { freeBeds: 2 });
  expect(rooms(d)[0]).toMatchObject({ freeBeds: 2, listing: { id: r.listing!.id, status: "active", daysLeft: null } });
});

test("the property's details reach every room, the tick covers all rooms, and expired rooms repost", async () => {
  const { o, id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000, verified: false });
  const ids = rooms(d).map((r) => r.listing!.id);
  expect(d.building.verified).toBe(false);

  const kept = (await getFieldBuilding(repos, admin, id)).input.photos;
  await updateFieldBuilding(repos, admin, id, { input: await details(o.id, { title: "Sai Residency", locality: "Kondapur", photos: kept, availableFor: "anyone" }) });
  for (const lid of ids) expect((await repos.properties.get(lid))!).toMatchObject({ availableFor: "anyone", location: { locality: "Kondapur" }, status: "active" });
  expect((await repos.properties.get(ids[0]))!.title).toBe("Sai Residency · Room 101");

  expect((await verifyFieldBuilding(repos, admin, id, { verified: true, note: "Visited" })).building.verified).toBe(true);
  expect((await getPropertyDetail(repos, ids[1], null)).safety?.verified).toBe(true);

  // Fifteen days later both rooms have run out; one press brings them back.
  for (const lid of ids) await repos.properties.update(lid, { expiresAt: new Date(Date.now() - 1000) });
  expect((await getFieldBuilding(repos, admin, id)).building).toMatchObject({ onlineRooms: 0, expiredRooms: 2 });
  expect((await repostFieldRooms(repos, admin, id)).building).toMatchObject({ onlineRooms: 2, expiredRooms: 0 });
});

test("a room, a floor and the whole property can be deleted, with their listings", async () => {
  const { o, id } = await pg();
  await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  let d = await addFieldRooms(repos, admin, id, { floor: 2, first: "201", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  const all = rooms(d);

  d = await deleteFieldRoom(repos, admin, all[0].id);
  expect(rooms(d).map((r) => r.number)).toEqual(["102", "201", "202"]);
  expect(await repos.properties.get(all[0].listing!.id)).toBeNull();
  expect(await repos.docs<Raw>("units").get(all[0].id)).toBeNull();

  d = await deleteFieldFloor(repos, admin, id, 2);
  expect(d.floors.map((f) => f.floor)).toEqual([1]);
  expect((await repos.docs<Raw>("buildings").get(id))!.floors).toEqual([{ floor: 1, rooms: 1 }]);

  await expect(deleteFieldOwner(repos, admin, o.id)).rejects.toThrow();
  await deleteFieldBuilding(repos, admin, id);
  expect(await repos.docs<Raw>("buildings").get(id)).toBeNull();
  expect(await repos.properties.listByOwner(o.id)).toHaveLength(0);
  expect((await fieldOwnerDetail(repos, admin, o.id)).buildings).toHaveLength(0);
  await deleteFieldOwner(repos, admin, o.id);
});

test("giving access moves the property and its rooms to the owner, and the team can no longer change them", async () => {
  const { o, id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  memoryStore().users.set("u9", { ...makeUser("u9", false), email: "ramesh@example.com" });
  await repos.docs<Raw>("users").set("u9", { name: "Ramesh", email: "ramesh@example.com" });

  await handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" });
  expect((await repos.docs<Raw>("buildings").get(id))!.ownerId).toBe("u9");
  for (const r of rooms(d)) {
    expect((await repos.docs<Raw>("units").get(r.id))!.ownerId).toBe("u9");
    expect((await repos.properties.get(r.listing!.id))!).toMatchObject({ ownerId: "u9", status: "active", unitId: r.id });
  }
  const after = await getFieldBuilding(repos, admin, id);
  expect(after.building.handedOver).toBe(true);
  await expect(addFieldRooms(repos, admin, id, { floor: 1, first: "103", count: 1, type: "pg", sharing: "2_sharing", rent: 7000 })).rejects.toThrow("owner’s own account");
  await expect(updateFieldRoom(repos, admin, rooms(d)[0].id, { rent: 1 })).rejects.toThrow("owner’s own account");
  await expect(deleteFieldBuilding(repos, admin, id)).rejects.toThrow("owner’s own account");
});

test("a handover that stopped half-way is finished by trying again: rooms left behind follow their property", async () => {
  const { o, id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  memoryStore().users.set("u9", { ...makeUser("u9", false), email: "ramesh@example.com" });
  await repos.docs<Raw>("users").set("u9", { name: "Ramesh", email: "ramesh@example.com" });
  // As a first try that failed left it: the listings and the property moved, the rooms and the owner's record did not.
  await repos.properties.transferOwner(o.id, "u9");
  await repos.docs<Raw>("buildings").merge(id, { ownerId: "u9" });

  const done = await handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" });
  expect(done).toMatchObject({ uid: "u9", listings: 2 });
  for (const r of rooms(d)) expect((await repos.docs<Raw>("units").get(r.id))!.ownerId).toBe("u9");
  expect((await fieldOwnerDetail(repos, admin, o.id)).owner.linkedUid).toBe("u9");
  // The record of it names every listing handed over, whichever try moved it.
  const log = (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === "field_owner.handover");
  expect(log).toHaveLength(1);
  expect(((log[0].after as Raw).listings as string[]).sort()).toEqual(rooms(d).map((r) => r.listing!.id).sort());
});

test("a handover that began for one account can’t be finished with another", async () => {
  const { o, id } = await pg();
  await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 1, type: "pg", sharing: "2_sharing", rent: 7000 });
  for (const uid of ["u9", "u10"]) {
    memoryStore().users.set(uid, { ...makeUser(uid, false), email: `${uid}@example.com` });
    await repos.docs<Raw>("users").set(uid, { name: uid, email: `${uid}@example.com` });
  }
  await repos.properties.transferOwner(o.id, "u9");
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "u10@example.com" })).rejects.toThrow("another account");
  expect((await repos.docs<Raw>("buildings").get(id))!.ownerId).toBe(o.id);
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "u9@example.com" })).resolves.toMatchObject({ uid: "u9", listings: 1 });
});

test("a room whose listing EasyStay hid stays offline through a repost, an edit of the property and an edit of the room", async () => {
  const { o, id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  const [hiddenRoom, other] = rooms(d);
  await moderateListing(repos, admin, hiddenRoom.listing!.id, { hide: true, reason: "Photos of another building" });
  expect((await repos.properties.get(hiddenRoom.listing!.id))!.status).toBe("paused");

  await repostFieldRooms(repos, admin, id);
  await updateFieldBuilding(repos, admin, id, { input: await details(o.id, { title: "Sri Sai Mens PG (new)" }) });
  await updateFieldRoom(repos, admin, hiddenRoom.id, { rent: 7200, freeBeds: 2 });
  expect((await repos.properties.get(hiddenRoom.listing!.id))!).toMatchObject({ status: "paused", rent: 7200 });
  expect((await repos.properties.get(other.listing!.id))!.status).toBe("active");

  // With every room that has a free bed hidden, a repost says so instead of doing nothing.
  await moderateListing(repos, admin, other.listing!.id, { hide: true, reason: "Same" });
  await expect(repostFieldRooms(repos, admin, id)).rejects.toThrow("hidden on the website");

  await moderateListing(repos, admin, hiddenRoom.listing!.id, { hide: false });
  await repostFieldRooms(repos, admin, id);
  expect((await repos.properties.get(hiddenRoom.listing!.id))!.status).toBe("active");
  expect((await repos.properties.get(other.listing!.id))!.status).toBe("paused");
});

test("ticking or unticking a property's verification records what it was before", async () => {
  const { id } = await pg();
  await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 1, type: "pg", sharing: "2_sharing", rent: 7000, verified: true, verifiedNote: "Visited" });
  await verifyFieldBuilding(repos, admin, id, { verified: false });
  const log = (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === "field_building.verified");
  expect(log).toMatchObject([{ before: { verified: true }, after: { verified: false } }]);
});

test("a property the team registers is in a city EasyStay offers; one already elsewhere keeps its city", async () => {
  const o = await owner();
  await expect(createFieldBuilding(repos, admin, { ownerId: o.id, kind: "PG", input: await details(o.id, { city: "Atlantis" }) })).rejects.toMatchObject({ code: "invalid_input", details: { city: expect.any(String) } });
  const d = await createFieldBuilding(repos, admin, { ownerId: o.id, kind: "PG", input: await details(o.id, { city: "pune" }) });
  expect((await repos.docs<Raw>("buildings").get(d.building.id))!.city).toBe("Pune");

  const pune = (await repos.content.listCities()).find((c) => c.id === "pune")!;
  await repos.content.upsertCity({ ...pune, active: false });
  await updateFieldBuilding(repos, admin, d.building.id, { input: await details(o.id, { city: "Pune", title: "Renamed PG" }) });
  expect((await repos.docs<Raw>("buildings").get(d.building.id))!).toMatchObject({ name: "Renamed PG", city: "Pune" });
  await expect(updateFieldBuilding(repos, admin, d.building.id, { input: await details(o.id, { city: "Atlantis" }) })).rejects.toMatchObject({ details: { city: expect.any(String) } });
});

test("a property's rooms get the Verified tick only with a note of how the place was confirmed", async () => {
  const { id } = await pg();
  const room = { floor: 1, first: "101", count: 1, type: "pg", sharing: "2_sharing", rent: 7000 };
  const log = async (action: string) => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === action);
  // The first rooms: ticked only when asked, and then with the note.
  await expect(addFieldRooms(repos, admin, id, { ...room, verified: true })).rejects.toMatchObject({ code: "invalid_input", details: { verifiedNote: "required" } });
  expect(rooms(await getFieldBuilding(repos, admin, id))).toHaveLength(0);
  let d = await addFieldRooms(repos, admin, id, room);
  expect(d.building.verified).toBe(false);

  await expect(verifyFieldBuilding(repos, admin, id, { verified: true })).rejects.toMatchObject({ code: "invalid_input", details: { note: "required" } });
  d = await verifyFieldBuilding(repos, admin, id, { verified: true, note: "Visited 20 Dec" });
  expect(d.building.verified).toBe(true);
  expect(await log("field_building.verified")).toMatchObject([{ before: { verified: false }, after: { verified: true }, note: "Visited 20 Dec" }]);

  // More rooms of a verified property follow it; no second note.
  d = await addFieldRooms(repos, admin, id, { ...room, first: "102" });
  const second = rooms(d).find((r) => r.number === "102")!;
  expect((await getPropertyDetail(repos, second.listing!.id, null)).safety?.verified).toBe(true);
  await verifyFieldBuilding(repos, admin, id, { verified: false });
});

test("the first rooms of a property can be added verified, with the note on the audit log", async () => {
  const { id } = await pg();
  const d = await addFieldRooms(repos, admin, id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000, verified: true, verifiedNote: "Visited with the owner" });
  expect(d.building.verified).toBe(true);
  const [entry] = (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === "field_rooms.add");
  expect(entry).toMatchObject({ after: { verified: true }, note: "Visited with the owner" });
});
