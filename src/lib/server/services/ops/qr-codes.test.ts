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
import { assignQrCode, createQrBatch, getQrCode, listQrCodes, ownerPropertyQr, qrProperties, scanQrCode, teamPropertyQr, unassignQrCode } from "./qr-codes";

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
  expect(await scanQrCode(repos, code)).toEqual({ status: "closed" });
  const withRooms = await addFieldRooms(repos, root, b.building.id, { floor: 1, first: "101", count: 2, type: "pg", sharing: "2_sharing", rent: 7000 });
  const rooms = withRooms.floors[0].rooms;
  const first = await scanQrCode(repos, code);
  expect(first.status).toBe("open");
  const openRoom = rooms.find((r) => first.status === "open" && first.path.endsWith(`/${r.listing!.slug}`))!;
  await updateFieldRoom(repos, root, openRoom.id, { freeBeds: 0 });
  const second = await scanQrCode(repos, code);
  expect(second.status).toBe("open");
  expect(second).not.toEqual(first);
  // A room's poster gets the property's code, the same for every room.
  const [q1, q2] = [await teamPropertyQr(repos, added, { listingId: rooms[0].listing!.id }), await teamPropertyQr(repos, added, { listingId: rooms[1].listing!.id })];
  expect(q1).toEqual(q2);
  expect(q1.code).not.toBe(code);
});

test("an owner gets one lasting code for their own listing", async () => {
  const { ownerId, id } = await listing();
  const byTeam = await teamPropertyQr(repos, added, { listingId: id });
  memoryStore().users.set("u1", { ...makeUser("u1"), email: "ramesh@example.com" });
  await expect(ownerPropertyQr(repos, makeAuth("u1"), id)).rejects.toMatchObject({ code: "not_found" });
  await repos.docs("users").set("u1", { name: "Ramesh Rao", email: "ramesh@example.com" });
  await handoverFieldOwner(repos, root, ownerId, { account: "ramesh@example.com" });
  // The board the team printed keeps working, and the owner's own poster has the same code.
  expect(await ownerPropertyQr(repos, makeAuth("u1"), id)).toEqual(byTeam);
  expect((await scanQrCode(repos, byTeam.code)).status).toBe("open");
  await expect(unassignQrCode(repos, root, byTeam.code)).rejects.toMatchObject({ code: "conflict" });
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
