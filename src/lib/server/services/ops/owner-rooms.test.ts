import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import {
  addOwnerRooms,
  addOwnerTenant,
  deleteOwnerBuilding,
  deleteOwnerRoom,
  deleteOwnerTenant,
  getOwnerBuilding,
  setOwnerRoomOnline,
  updateOwnerBuilding,
  updateOwnerRoom,
  updateOwnerTenant,
  vacateOwnerTenant,
} from "./owner-rooms";

type Raw = { id: string } & Record<string, unknown>;
const boss = { ...makeAuth("a1"), admin: true };
let repos: Repositories;
const doc = (path: string, id: string) => repos.docs<Raw>(path).get(id);
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 200 })).map((a) => a.action);
const rooms = (d: Awaited<ReturnType<typeof getOwnerBuilding>>) => d.floors.flatMap((f) => f.rooms);

beforeEach(async () => {
  repos = createMemoryRepositories();
  await repos.docs<Raw>("users").set("o1", { name: "Rahul", role: "owner", ownerSettings: { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", visitSlots: ["10-12"] } });
  await repos.docs<Raw>("buildings").set("b1", {
    ownerId: "o1", name: "Sai Mens PG", kind: "PG", city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "12", landmark: "", pinCode: "500081",
    gender: "MALE", photoUrls: ["a", "b", "c"], furnishing: null, food: true, amenities: ["WIFI"], electricity: null, description: "", floors: [], createdAt: 1, showWhenFull: false,
    tenantUids: ["keep-me"],
  });
});

test("only a super admin changes an owner's property; any admin can look", async () => {
  await repos.docs<Raw>("userMeta").set("m9", { admin: true });
  const added = makeAuth("m9");
  expect((await getOwnerBuilding(repos, added, "b1")).canEdit).toBe(false);
  expect((await getOwnerBuilding(repos, boss, "b1")).canEdit).toBe(true);
  await expect(addOwnerRooms(repos, added, "b1", { floor: 1, first: "101", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000 })).rejects.toThrow("Only a super admin");
  await expect(updateOwnerBuilding(repos, added, "b1", { name: "X" })).rejects.toThrow("Only a super admin");
  await expect(getOwnerBuilding(repos, makeAuth("x1"), "b1")).rejects.toThrow("Admin access required.");
});

test("rooms are added vacant, go online with the owner's numbers, and follow their tenants", async () => {
  let d = await addOwnerRooms(repos, boss, "b1", { floor: 1, first: "101", count: 2, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000, deposit: 5000 });
  const [r101, r102] = rooms(d);
  expect(r101).toMatchObject({ number: "101", size: "SHARING_2", rent: 7000, listing: null, beds: [{ key: "A", toLet: false, tenancyId: null }, { key: "B", toLet: false, tenancyId: null }] });
  expect((await doc("units", r101.id))!).toMatchObject({ ownerId: "o1", buildingId: "b1" });
  await expect(addOwnerRooms(repos, boss, "b1", { floor: 2, first: "102", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000 })).rejects.toThrow("Room 102 is already");
  await expect(addOwnerRooms(repos, boss, "b1", { floor: 2, first: "201", count: 1, type: "FLAT", size: "BHK_1", rent: 7000 })).rejects.toThrow("kind of room");

  // Both beds offered: a listing appears, live for 15 days, with the owner's own contact numbers.
  d = await setOwnerRoomOnline(repos, boss, r101.id, { action: "offer" });
  const listing = rooms(d)[0].listing!;
  expect(listing.status).toBe("ACTIVE");
  expect((await doc("properties", listing.id))!).toMatchObject({ ownerId: "o1", name: "Sai Mens PG · Room 101", unitId: r101.id, availableBeds: 2, rent: 7000, status: "ACTIVE" });
  expect((await doc(`properties/${listing.id}/private`, "contact"))!).toMatchObject({ phone: "+91 98765 43210", ownerId: "o1" });

  // A tenant takes bed A: one bed left online. A second fills the room: the listing reads rented.
  d = await addOwnerTenant(repos, boss, r101.id, { bed: "A", name: "Arjun", phone: "9123456789", rent: 7200, deposit: 5000 });
  const a = rooms(d)[0].beds[0];
  expect(a).toMatchObject({ toLet: false, tenant: { name: "Arjun", phone: "+91 91234 56789", rent: 7200 } });
  expect((await doc("properties", listing.id))!).toMatchObject({ availableBeds: 1, status: "ACTIVE" });
  await expect(addOwnerTenant(repos, boss, r101.id, { bed: "A", name: "Other", phone: "9123456780" })).rejects.toThrow("A tenant is staying there");
  d = await addOwnerTenant(repos, boss, r101.id, { bed: "B", name: "Vikram", phone: "9123456780" });
  expect((await doc("properties", listing.id))!).toMatchObject({ availableBeds: 0, status: "RENTED" });
  expect(rooms(d)[0].beds[1].tenant).toMatchObject({ name: "Vikram", rent: 7000 });

  // A lived-in room can't shrink or be deleted; its rent and number can change.
  await expect(updateOwnerRoom(repos, boss, r101.id, { size: "SHARING_1" })).rejects.toThrow("A tenant is staying there");
  await expect(deleteOwnerRoom(repos, boss, r101.id, { reason: "x" })).rejects.toThrow("has a tenant");
  d = await updateOwnerRoom(repos, boss, r101.id, { number: "101A", rent: 7500 });
  expect(rooms(d)[0]).toMatchObject({ number: "101A", rent: 7500 });
  expect((await doc("properties", listing.id))!).toMatchObject({ name: "Sai Mens PG · Room 101A", rent: 7500 });
  await expect(updateOwnerRoom(repos, boss, r102.id, { number: "101a" })).rejects.toThrow("already in this property");

  // Arjun's details are corrected; then he moves out and his bed goes back online.
  await updateOwnerTenant(repos, boss, a.tenant!.id, { name: "Arjun Rao", rent: 7300 });
  expect((await doc("tenancies", a.tenant!.id))!).toMatchObject({ name: "Arjun Rao", rent: 7300, phone: "+91 91234 56789", updatedBy: "o1" });
  await expect(deleteOwnerTenant(repos, boss, a.tenant!.id, { reason: "x" })).rejects.toThrow("still lives here");
  d = await vacateOwnerTenant(repos, boss, a.tenant!.id, { toLet: true, reason: "MOVED_CITY" });
  expect(rooms(d)[0].beds[0]).toMatchObject({ toLet: true, tenancyId: null });
  expect((await doc("tenancies", a.tenant!.id))!).toMatchObject({ endReason: "MOVED_CITY" });
  expect((await doc("tenancies", a.tenant!.id))!.leftAt).toEqual(expect.any(Number));
  expect((await doc("properties", listing.id))!).toMatchObject({ availableBeds: 1, status: "ACTIVE" });
  expect(d.former).toMatchObject([{ name: "Arjun Rao", room: "Room 101A" }]);
  await expect(vacateOwnerTenant(repos, boss, a.tenant!.id, { toLet: false })).rejects.toThrow("already moved out");

  // His record can now be deleted, with the rent he reported.
  await repos.docs<Raw>("rentMonths").set("rm1", { tenancyId: a.tenant!.id, status: "SENT" });
  await expect(deleteOwnerTenant(repos, boss, a.tenant!.id, {})).rejects.toThrow("Say why");
  d = await deleteOwnerTenant(repos, boss, a.tenant!.id, { reason: "Entered twice" });
  expect(d.former).toHaveLength(0);
  expect(await doc("rentMonths", "rm1")).toBeNull();

  // Withdrawn: nothing offered, so the listing is no longer live.
  d = await setOwnerRoomOnline(repos, boss, r101.id, { action: "withdraw" });
  expect((await doc("properties", listing.id))!).toMatchObject({ availableBeds: 0 });
  expect((await doc("properties", listing.id))!.status).not.toBe("ACTIVE");
  expect(await audits()).toEqual(expect.arrayContaining(["owner_rooms.add", "owner_room.offer", "owner_tenant.add", "owner_room.edit", "owner_tenant.edit", "owner_tenant.move_out", "owner_tenant.delete"]));
});

test("the property's details reach its rooms' listings, and what the app keeps on it survives", async () => {
  const d = await addOwnerRooms(repos, boss, "b1", { floor: 0, first: "G1", count: 1, type: "PG_HOSTEL", size: "SHARING_1", rent: 9000 });
  const listing = rooms(await setOwnerRoomOnline(repos, boss, rooms(d)[0].id, { action: "offer" }))[0].listing!;
  await expect(updateOwnerBuilding(repos, boss, "b1", { name: "S", locality: "", gender: "NOBODY", pinCode: "12" })).rejects.toMatchObject({ details: { name: expect.any(String), locality: expect.any(String), gender: expect.any(String), pinCode: expect.any(String) } });

  const saved = await updateOwnerBuilding(repos, boss, "b1", { name: "Sai Residency", locality: "Kondapur", houseNumber: "14", landmark: "Near metro", pinCode: "500084", gender: "ANYONE", furnishing: "SEMI", food: false, amenities: ["AC", "NOPE"], electricity: "METERED", description: "Quiet", showWhenFull: true });
  expect(saved.building).toMatchObject({ name: "Sai Residency", locality: "Kondapur", gender: "ANYONE", furnishing: "SEMI", food: false, amenities: ["AC"], electricity: "METERED", showWhenFull: true, city: "Hyderabad", photos: 3 });
  expect((await doc("buildings", "b1"))!).toMatchObject({ tenantUids: ["keep-me"], photoUrls: ["a", "b", "c"], ownerId: "o1" });
  expect((await doc("properties", listing.id))!).toMatchObject({ name: "Sai Residency · Room G1", locality: "Kondapur", gender: "ANYONE", status: "ACTIVE", ownerId: "o1" });
});

test("a room nobody lives in and then the whole property can be deleted; a room with no photos can't go online", async () => {
  let d = await addOwnerRooms(repos, boss, "b1", { floor: 1, first: "101", count: 2, type: "PG_HOSTEL", size: "SHARING_1", rent: 9000 });
  const [x, y] = rooms(d);
  const listing = rooms(await setOwnerRoomOnline(repos, boss, x.id, { action: "offer" }))[0].listing!;
  d = await addOwnerTenant(repos, boss, y.id, { bed: y.beds[0].key, name: "Kiran", phone: "9000000001" });
  const kiran = rooms(d)[1].beds[0].tenant!;

  await expect(deleteOwnerRoom(repos, boss, x.id, {})).rejects.toThrow("Say why");
  await expect(deleteOwnerBuilding(repos, boss, "b1", { reason: "Closed" })).rejects.toThrow("has a tenant");
  d = await deleteOwnerRoom(repos, boss, x.id, { reason: "Converted to a store room" });
  expect(rooms(d).map((r) => r.number)).toEqual(["102"]);
  expect(await doc("properties", listing.id)).toBeNull();
  expect(await doc(`properties/${listing.id}/private`, "contact")).toBeNull();

  await vacateOwnerTenant(repos, boss, kiran.id, { toLet: false });
  await deleteOwnerBuilding(repos, boss, "b1", { reason: "Closed" });
  expect(await doc("buildings", "b1")).toBeNull();
  expect(await doc("units", y.id)).toBeNull();
  // Like the owner's own delete, the record of who lived there is kept.
  expect(await doc("tenancies", kiran.id)).not.toBeNull();

  await repos.docs<Raw>("buildings").set("b2", { ownerId: "o1", name: "No photos", kind: "PG", city: "Hyderabad", locality: "Madhapur", gender: "MALE", photoUrls: [], floors: [], createdAt: 1 });
  const r = rooms(await addOwnerRooms(repos, boss, "b2", { floor: 0, first: "1", count: 1, type: "PG_HOSTEL", size: "SHARING_1", rent: 5000 }))[0];
  await expect(setOwnerRoomOnline(repos, boss, r.id, { action: "offer" })).rejects.toThrow("at least 3 photos");
  await repos.docs<Raw>("buildings").set("b3", { ownerId: "fo_abc", name: "Team's", kind: "PG", city: "Hyderabad", locality: "Madhapur", gender: "MALE", photoUrls: [], floors: [], createdAt: 1 });
  await expect(getOwnerBuilding(repos, boss, "b3")).rejects.toThrow("Add properties");
});
