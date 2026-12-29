import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import {
  addOwnerRooms,
  addOwnerTenant,
  assertTenantGone,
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
import { without } from "./team-shared";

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

test("a room whose listing EasyStay hid can't be put back online from here", async () => {
  const d = await addOwnerRooms(repos, boss, "b1", { floor: 0, first: "G1", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 9000 });
  const room = rooms(d)[0];
  const listing = rooms(await setOwnerRoomOnline(repos, boss, room.id, { action: "offer", bed: "A" }))[0].listing!;
  // Hidden by the team: taken offline, with the reason on its safety record.
  await repos.docs<Raw>("properties").merge(listing.id, { status: "PAUSED" });
  await repos.docs<Raw>("propertySafety").set(listing.id, { hidden: true, hiddenReason: "Fake photos" });

  await expect(setOwnerRoomOnline(repos, boss, room.id, { action: "repost" })).rejects.toThrow("hidden on the website");
  await expect(setOwnerRoomOnline(repos, boss, room.id, { action: "offer", bed: "B" })).rejects.toThrow("hidden on the website");
  expect((await doc("properties", listing.id))!.status).toBe("PAUSED");
  // Taking a bed off, or a tenant moving in, is still allowed: neither shows the listing again.
  await setOwnerRoomOnline(repos, boss, room.id, { action: "withdraw" });
  expect((await doc("properties", listing.id))!.status).not.toBe("ACTIVE");

  await repos.docs<Raw>("propertySafety").merge(listing.id, { hidden: false, hiddenReason: null });
  await setOwnerRoomOnline(repos, boss, room.id, { action: "offer" });
  expect((await doc("properties", listing.id))!.status).toBe("ACTIVE");
});

/** The store, with `change` written to a room right after the edit's own read of it (the second read of the room). */
function racing(change: Record<string, unknown>): Repositories {
  const real = repos.docs.bind(repos);
  let reads = 0;
  return {
    ...repos,
    docs: <T extends { id: string }>(path: string) => {
      const store = real<T>(path);
      if (path !== "units") return store;
      return {
        ...store,
        get: async (id: string) => {
          const seen = await store.get(id);
          if (++reads === 2) await real<Raw>("units").merge(id, change);
          return seen;
        },
      };
    },
  };
}

test("an edit planned from a room that changed meanwhile is refused, not written over the change", async () => {
  const d = await addOwnerRooms(repos, boss, "b1", { floor: 1, first: "101", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000 });
  const room = rooms(d)[0];
  // The owner adds a tenant in the app just after this edit read the room.
  const tenantAdded = { beds: { A: { toLet: false, tenancyId: "t-app" }, B: { toLet: false, tenancyId: null } } };
  await expect(updateOwnerRoom(racing(tenantAdded), boss, room.id, { rent: 7500 })).rejects.toThrow("changed while you were editing");
  expect((await doc("units", room.id))!).toMatchObject({ rent: 7000, beds: { A: { tenancyId: "t-app" } } });
  expect(await audits()).not.toContain("owner_room.edit");

  // With nothing changing underneath, the same edit goes through and keeps the tenant.
  await updateOwnerRoom(repos, boss, room.id, { rent: 7500 });
  expect((await doc("units", room.id))!).toMatchObject({ rent: 7500, beds: { A: { tenancyId: "t-app" } } });

  // The same when the edit also writes the room's listing: neither is written.
  const listing = rooms(await setOwnerRoomOnline(repos, boss, room.id, { action: "offer", bed: "B" }))[0].listing!;
  await expect(updateOwnerRoom(racing({ rent: 8100 }), boss, room.id, { rent: 7900 })).rejects.toThrow("changed while you were editing");
  expect((await doc("units", room.id))!.rent).toBe(8100);
  expect((await doc("properties", listing.id))!.rent).toBe(7500);
});

test("putting a room online or taking it off records what it was before", async () => {
  const d = await addOwnerRooms(repos, boss, "b1", { floor: 0, first: "G1", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 9000 });
  const room = rooms(d)[0];
  await setOwnerRoomOnline(repos, boss, room.id, { action: "offer" });
  await setOwnerRoomOnline(repos, boss, room.id, { action: "withdraw", bed: "A" });
  const log = await repos.docs<Raw>("auditLog").query({ limit: 50 });
  expect(log.find((a) => a.action === "owner_room.offer")).toMatchObject({ before: { toLet: 0, listing: null }, after: "all" });
  expect(log.find((a) => a.action === "owner_room.withdraw")).toMatchObject({ before: { toLet: 2, listing: "ACTIVE" }, after: "A" });
});

test("a tenant record with no dates isn't shown as a tenant; giving its joining date repairs it, and it can be ended", async () => {
  let d = await addOwnerRooms(repos, boss, "b1", { floor: 1, first: "101", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000 });
  const room = rooms(d)[0].id;
  d = await addOwnerTenant(repos, boss, room, { bed: "A", name: "Arjun", phone: "9123456789" });
  d = await addOwnerTenant(repos, boss, room, { bed: "B", name: "Vikram", phone: "9123456780" });
  const [a, b] = rooms(d)[0].beds.map((x) => x.tenancyId!);
  for (const id of [a, b]) await repos.docs<Raw>("tenancies").set(id, without((await doc("tenancies", id))!, "id", "joinedAt", "createdAt"));

  d = await getOwnerBuilding(repos, boss, "b1");
  expect(rooms(d)[0].beds).toMatchObject([{ tenancyId: a, tenant: null }, { tenancyId: b, tenant: null }]);

  // An edit never writes a joining date of 1970 over the gap: the date has to be given.
  await expect(updateOwnerTenant(repos, boss, a, { rent: 7300 })).rejects.toMatchObject({ code: "invalid_input", details: { joinedAt: expect.any(String) } });
  expect((await doc("tenancies", a))!.joinedAt).toBeUndefined();
  const joined = Date.now() - 30 * 86_400_000;
  d = await updateOwnerTenant(repos, boss, a, { joinedAt: joined });
  expect(rooms(d)[0].beds[0].tenant).toMatchObject({ name: "Arjun", joinedAt: joined });

  // The other one has left: recording the move-out frees the bed.
  d = await vacateOwnerTenant(repos, boss, b, { toLet: false });
  expect(rooms(d)[0].beds[1]).toMatchObject({ tenancyId: null, tenant: null });
});

test("a bed isn't freed as 'record gone' while the tenant's record is there with no move-out", async () => {
  await repos.docs<Raw>("tenancies").set("here", { buildingId: "b1", name: "Arjun", joinedAt: 5, leftAt: null });
  await repos.docs<Raw>("tenancies").set("left", { buildingId: "b1", name: "Vikram", joinedAt: 5, leftAt: 9 });
  await expect(assertTenantGone(repos, "here")).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("record still exists") });
  await expect(assertTenantGone(repos, "left")).resolves.toBeUndefined();
  await expect(assertTenantGone(repos, "never-was")).resolves.toBeUndefined();
});

test("a tenant's rent day can be set, kept, and cleared back to the day they joined", async () => {
  let d = await addOwnerRooms(repos, boss, "b1", { floor: 1, first: "101", count: 1, type: "PG_HOSTEL", size: "SHARING_2", rent: 7000 });
  const room = rooms(d)[0].id;
  d = await addOwnerTenant(repos, boss, room, { bed: "A", name: "Arjun", phone: "9123456789", dueDay: 5 });
  const id = rooms(d)[0].beds[0].tenancyId!;
  await repos.docs<Raw>("tenancies").merge(id, { payments: { "202612": 7000 } });

  // Left out of an edit, the day stays.
  await updateOwnerTenant(repos, boss, id, { rent: 7100 });
  expect((await doc("tenancies", id))!.dueDay).toBe(5);

  // null takes the field off the record, as the app stores "the day they joined"; nothing else goes.
  d = await updateOwnerTenant(repos, boss, id, { dueDay: null });
  const stored = (await doc("tenancies", id))!;
  expect("dueDay" in stored).toBe(false);
  expect(stored).toMatchObject({ name: "Arjun", rent: 7100, unitId: room, bed: "A", payments: { "202612": 7000 }, updatedBy: "o1" });
  expect(rooms(d)[0].beds[0].tenant!.dueDay).toBeNull();
  const edits = (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === "owner_tenant.edit");
  expect(edits).toContainEqual(expect.objectContaining({ before: expect.objectContaining({ dueDay: 5 }), after: expect.objectContaining({ dueDay: null }) }));

  await updateOwnerTenant(repos, boss, id, { dueDay: 12 });
  expect((await doc("tenancies", id))!.dueDay).toBe(12);
});

test("a property the team added is refused with a reason the console can read", async () => {
  await repos.docs<Raw>("buildings").set("bf", { ownerId: "fo_abc", name: "Team PG", kind: "PG", city: "Hyderabad", locality: "Madhapur", createdAt: 1 });
  const refusal = { code: "conflict", message: "The team added this property. Change it under Properties › Add properties.", details: { reason: "team_added" } };
  await expect(getOwnerBuilding(repos, boss, "bf")).rejects.toMatchObject(refusal);
  await expect(updateOwnerBuilding(repos, boss, "bf", { name: "X" })).rejects.toMatchObject(refusal);
});
