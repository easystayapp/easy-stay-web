import { resolveListing } from "../slugs";
import { beforeEach, expect, test } from "vitest";
import { stickerPages } from "@/components/admin/qr/qr-sheet";
import { parseQrCode } from "@/lib/domain/qr";
import { makeAuth, makeUser } from "@/test/factories";
import type { PropertyInput } from "@/lib/domain/validation";
import { getFileStorage } from "@/lib/server/repositories";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { createFieldListing, createFieldOwner, deleteFieldListing, handoverFieldOwner } from "./field";
import { addFieldRooms, createFieldBuilding, updateFieldRoom } from "./field-buildings";
import { assignQrCode, assignedQr, createQrBatch, getQrCode, listQrCodes, qrProperties, scanQrCode, teamPropertyQr, unassignQrCode } from "./qr-codes";

const root = { ...makeAuth("a1"), admin: true };
const added = makeAuth("a2");
const stranger = makeAuth("x1");
let repos: Repositories;

async function input(ownerId: string, over: Partial<PropertyInput> = {}): Promise<PropertyInput> {
  const photos = await Promise.all([1, 2, 3].map((n) => getFileStorage().upload(`properties/${ownerId}/p${n}.jpg`, new Uint8Array([1]), "image/jpeg")));
  return {
    type: "pg", sharing: "2_sharing", title: "Sri Sai PG", rent: 7500, deposit: 5000, city: "Hyderabad", locality: "Madhapur",
    address: "Plot 12, Road 3", geo: null, photos, availableFor: "male", whatsapp: "", furnishing: null, food: true, amenities: ["wifi"],
    electricity: null, availableFrom: null, description: "", ...over,
  };
}

const newOwner = () => createFieldOwner(repos, root, { name: "Ramesh Rao", phone: "98765 43210" });
async function listing(title = "Sri Sai PG", ownerId?: string) {
  const o = ownerId ?? (await newOwner()).id;
  return { ownerId: o, id: (await createFieldListing(repos, root, { ownerId: o, input: await input(o, { title }) })).listing.id };
}
const blank = async () => (await createQrBatch(repos, root, { count: 1 })).codes[0];

beforeEach(async () => {
  repos = createMemoryRepositories();
  await repos.docs("userMeta").set("a2", { admin: true });
});

test("any admin assigns a code; only a super admin makes, lists and unassigns them", async () => {
  const code = await blank();
  const { id } = await listing();
  const target = { kind: "listing", id };
  for (const who of [added, stranger]) {
    await expect(createQrBatch(repos, who, { count: 1 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(listQrCodes(repos, who, null)).rejects.toMatchObject({ code: "forbidden" });
    await expect(unassignQrCode(repos, who, code)).rejects.toMatchObject({ code: "forbidden" });
  }
  await expect(getQrCode(repos, stranger, code)).rejects.toMatchObject({ code: "forbidden" });
  await expect(assignQrCode(repos, stranger, code, target)).rejects.toMatchObject({ code: "forbidden" });
  await expect(qrProperties(repos, stranger, null)).rejects.toMatchObject({ code: "forbidden" });
  await expect(teamPropertyQr(repos, stranger, {})).rejects.toMatchObject({ code: "forbidden" });

  expect((await getQrCode(repos, added, code)).target).toBeNull();
  expect((await qrProperties(repos, added, id)).items).toHaveLength(1);
  expect((await assignQrCode(repos, added, code, target)).property?.id).toBe(id);
  await expect(unassignQrCode(repos, added, code)).rejects.toMatchObject({ code: "forbidden" });
});

test("a batch is that many different blank codes, listed together", async () => {
  for (const count of [0, 97, 1.5, "3", undefined]) await expect(createQrBatch(repos, root, { count })).rejects.toMatchObject({ code: "invalid_input" });
  const made = await createQrBatch(repos, root, { count: 13, label: "Madhapur" });
  await blank();
  expect(new Set(made.codes).size).toBe(13);
  const { items } = await listQrCodes(repos, root, made.batch);
  expect(items.map((r) => r.code).sort()).toEqual([...made.codes].sort());
  expect(items[0]).toMatchObject({ label: "Madhapur", target: null, source: "batch" });
  expect(items[0].url).toMatch(/\/qr\/[a-z2-9]{10}$/);
  expect((await listQrCodes(repos, root, null)).items).toHaveLength(14);
  expect(stickerPages(items, "Arial")).toHaveLength(2);
});

test("a blank code opens its property once assigned, by a link that is not the website link", async () => {
  const code = await blank();
  expect(await scanQrCode(repos, code)).toEqual({ status: "blank", code });
  const { id } = await listing();
  const d = await assignQrCode(repos, root, code, { kind: "listing", id });
  expect(d.property).toMatchObject({ name: "Sri Sai PG", ownerName: "Ramesh Rao", team: true });
  const path = "/properties/sri-sai-pg-madhapur-hyderabad";
  expect(await scanQrCode(repos, code.toUpperCase())).toEqual({ status: "open", path });
  expect(d.opens?.endsWith(path)).toBe(true);
  expect(d.url).not.toContain("sri-sai");
  expect(await scanQrCode(repos, "nonsense")).toEqual({ status: "unknown" });
});

test("an assigned code isn't overwritten; unassigned, it can move", async () => {
  const code = await blank();
  const a = await listing("First PG");
  const b = await listing("Second PG", a.ownerId);
  await assignQrCode(repos, root, code, { kind: "listing", id: a.id });
  await assignQrCode(repos, root, code, { kind: "listing", id: a.id }); // a second tap
  await expect(assignQrCode(repos, root, code, { kind: "listing", id: b.id })).rejects.toMatchObject({ code: "conflict" });
  await unassignQrCode(repos, root, code);
  expect((await scanQrCode(repos, code)).status).toBe("blank");
  expect((await assignQrCode(repos, root, code, { kind: "listing", id: b.id })).property?.name).toBe("Second PG");
  await expect(assignQrCode(repos, root, await blank(), { kind: "listing", id: "gone" })).rejects.toMatchObject({ code: "not_found" });
});

test("a building's code follows whichever room is online", async () => {
  const o = await newOwner();
  const b = await createFieldBuilding(repos, root, { ownerId: o.id, kind: "PG", input: await input(o.id) });
  const code = await blank();
  // Assigned before it has rooms, as when the property is added on the spot.
  expect((await assignQrCode(repos, root, code, { kind: "building", id: b.building.id })).opens).toBeNull();
  // Nothing online yet: the property itself, without its number, rent or street address.
  const resting = await scanQrCode(repos, code);
  expect(resting).toEqual({
    status: "resting",
    property: { id: b.building.id, name: "Sri Sai PG", place: "Madhapur, Hyderabad", city: "Hyderabad", photos: expect.any(Array), facts: ["Men only", "Food included", "Wi-Fi"], rooms: [] },
  });
  expect(resting.status === "resting" && resting.property.photos).toHaveLength(3);
  expect(JSON.stringify(resting)).not.toMatch(/98765|7500|Plot 12/);
  const withRooms = await addFieldRooms(repos, root, b.building.id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  const rooms = withRooms.floors[0].rooms;
  const slug = "sri-sai-pg-madhapur-hyderabad";
  // The link names the property and its place, never the room, and stays the same whichever room it opens.
  const opens = async () => {
    expect(await scanQrCode(repos, code)).toEqual({ status: "open", path: `/properties/${slug}` });
    const found = await resolveListing(repos, slug);
    expect(found).toMatchObject({ slug, whole: { building: { id: b.building.id } } });
    return found!.id;
  };
  const first = await opens();
  await updateFieldRoom(repos, root, rooms.find((r) => r.listing!.id === first)!.id, { freeBeds: 0 });
  expect(await opens()).not.toBe(first);
  // Every room taken: still the property's page, which says it is sold out.
  for (const r of rooms) await repos.properties.update(r.listing!.id, { status: "rented" });
  await opens();
  await repos.properties.update(rooms[0].listing!.id, { status: "active" });
  expect(await opens()).toBe(rooms[0].listing!.id);
  // A room's own link opens that room, under the property's name.
  expect(rooms[1].listing!.slug).toBeNull();
  await repos.properties.update(rooms[1].listing!.id, { status: "active" });
  const other = rooms.map((r) => r.listing!.id).find((id) => id !== first)!;
  expect(await resolveListing(repos, other)).toMatchObject({ id: other, slug, option: other });
  expect(await resolveListing(repos, slug, other)).toMatchObject({ id: other, slug, option: other });
  // Rented or paused since: its link leads to the property, not to "not available".
  for (const status of ["rented", "paused"] as const) {
    await repos.properties.update(other, { status });
    expect(await resolveListing(repos, other)).toMatchObject({ id: first, slug, option: null });
  }
  // Paused or expired: no room to open, but still the property.
  for (const r of rooms) await repos.properties.update(r.listing!.id, { status: "paused" });
  expect(await scanQrCode(repos, code)).toMatchObject({ status: "resting", property: { rooms: ["Room 101", "Room 102"].map((name) => ({ floor: 1, name, sharing: "2_sharing", status: "closed", rent: null, listingId: null })) } });
  expect(await resolveListing(repos, other)).toMatchObject({ id: null, slug, option: null });
  for (const r of rooms) await repos.properties.update(r.listing!.id, { status: "active", expiresAt: new Date(Date.now() - 1000) });
  expect((await scanQrCode(repos, code)).status).toBe("resting");
  expect((await getQrCode(repos, root, code)).opens).toBeNull();
  // Taken down by EasyStay: not shown this way either.
  await repos.docs("propertySafety").set(rooms[0].listing!.id, { hidden: true });
  expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
  await repos.docs("propertySafety").delete(rooms[0].listing!.id);
  await repos.properties.update(rooms[1].listing!.id, { adminBlocked: true });
  expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
  await repos.properties.update(rooms[1].listing!.id, { adminBlocked: false });
  // A room's poster gets the property's code, the same for every room.
  const [q1, q2] = [await teamPropertyQr(repos, added, { listingId: rooms[0].listing!.id }), await teamPropertyQr(repos, added, { listingId: rooms[1].listing!.id })];
  expect(q1).toEqual(q2);
  expect(q1.code).not.toBe(code);
});

test("an owner sees the code assigned to their listing, and never makes one", async () => {
  const { ownerId, id } = await listing();
  const mine = { kind: "listing", id };
  const u1 = makeAuth("u1");
  memoryStore().users.set("u1", { ...makeUser("u1"), email: "ramesh@example.com" });
  await repos.docs("users").set("u1", { name: "Ramesh Rao", email: "ramesh@example.com" });
  await expect(assignedQr(repos, u1, mine)).rejects.toMatchObject({ code: "not_found" });
  await handoverFieldOwner(repos, root, ownerId, { account: "ramesh@example.com" });

  expect(await assignedQr(repos, u1, mine)).toEqual({ qr: null });
  expect((await listQrCodes(repos, root, null)).items).toHaveLength(0);
  const board = await teamPropertyQr(repos, added, { listingId: id });
  expect((await assignedQr(repos, u1, mine)).qr).toEqual(board);
  await expect(unassignQrCode(repos, root, board.code)).rejects.toMatchObject({ code: "conflict" });
  // The one assigned by hand is the one on the gate.
  const code = await blank();
  await assignQrCode(repos, root, code, mine);
  expect((await assignedQr(repos, u1, mine)).qr?.code).toBe(code);
  await expect(assignedQr(repos, stranger, mine)).rejects.toMatchObject({ code: "not_found" });
});

test("a building's owner and caretakers see its code, with or without a room online", async () => {
  const o = await newOwner();
  const b = (await createFieldBuilding(repos, root, { ownerId: o.id, kind: "PG", input: await input(o.id) })).building.id;
  const code = await blank();
  await assignQrCode(repos, root, code, { kind: "building", id: b });
  await repos.docs("buildings").merge(b, { ownerId: "u1", members: { c1: "caretaker", t1: "tenant" } });
  for (const uid of ["u1", "c1"]) expect((await assignedQr(repos, makeAuth(uid), { kind: "building", id: b })).qr?.code).toBe(code);
  for (const uid of ["t1", "x1"]) await expect(assignedQr(repos, makeAuth(uid), { kind: "building", id: b })).rejects.toMatchObject({ code: "not_found" });
  await expect(assignedQr(repos, makeAuth("u1"), { kind: "other", id: b })).rejects.toMatchObject({ code: "not_found" });
});

test("a deleted property's code says so and can be used again", async () => {
  const code = await blank();
  const { id } = await listing();
  await assignQrCode(repos, root, code, { kind: "listing", id });
  await deleteFieldListing(repos, root, id);
  expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
  expect(await getQrCode(repos, root, code)).toMatchObject({ target: { id }, property: null, opens: null });
  expect((await unassignQrCode(repos, root, code)).target).toBeNull();
});

test("the property picker lists buildings, and finds a listing by its website link", async () => {
  const { id, ownerId } = await listing();
  const b = await createFieldBuilding(repos, root, { ownerId, kind: "PG", input: await input(ownerId, { title: "Lake View PG" }) });
  expect((await qrProperties(repos, root, null)).items).toContainEqual(expect.objectContaining({ kind: "building", id: b.building.id, name: "Lake View PG", ownerName: "Ramesh Rao" }));
  await teamPropertyQr(repos, added, { listingId: id });
  await scanQrCode(repos, (await listQrCodes(repos, root, null)).items[0].code); // names the listing
  const found = await qrProperties(repos, root, "https://www.easystay.in/properties/sri-sai-pg-madhapur-hyderabad?x=1");
  expect(found.items).toEqual([expect.objectContaining({ kind: "listing", id })]);
  expect((await qrProperties(repos, root, "%%%")).items).toEqual([]);
});

test("a code is read from itself or its link, in any case", () => {
  expect(parseQrCode(" ABCDEFGHJK ")).toBe("abcdefghjk");
  expect(parseQrCode("https://www.easystay.in/qr/abcdefghjk?utm=1")).toBe("abcdefghjk");
  for (const bad of ["", "abc", "abcdefghj0", "print", "https://x.y/properties/abcdefghjk"]) expect(parseQrCode(bad)).toBeNull();
});

test("a single listing's code shows the listing while it is offline, unless EasyStay took it down", async () => {
  const { id } = await listing();
  const code = await blank();
  await assignQrCode(repos, root, code, { kind: "listing", id });
  await repos.properties.update(id, { status: "paused" });
  expect(await scanQrCode(repos, code)).toMatchObject({ status: "resting", property: { name: "Sri Sai PG", place: "Madhapur, Hyderabad" } });
  await repos.properties.update(id, { status: "active", adminBlocked: true });
  expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
});

test("nothing is shown for an owner EasyStay suspended or blocked", async () => {
  const o = await newOwner();
  const b = (await createFieldBuilding(repos, root, { ownerId: o.id, kind: "PG", input: await input(o.id) })).building.id;
  const code = await blank();
  await assignQrCode(repos, root, code, { kind: "building", id: b });
  const stops: [string, Record<string, unknown>, Record<string, unknown>][] = [["s1", { banned: true }, {}], ["s2", { ownerBlocked: true }, {}], ["s3", {}, { role: "blocked" }]];
  for (const [uid, meta, user] of stops) {
    await repos.docs("userMeta").set(uid, meta);
    await repos.docs("users").set(uid, user);
    await repos.docs("buildings").merge(b, { ownerId: uid });
    expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
  }
  await repos.docs("buildings").merge(b, { ownerId: "fine" });
  expect((await scanQrCode(repos, code)).status).toBe("resting");
});
