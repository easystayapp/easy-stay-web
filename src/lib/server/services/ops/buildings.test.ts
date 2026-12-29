import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { blockBuildingListings, getBuilding, listBuildings } from "./buildings";

const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
/** 15 Dec 2026, mid-month, so the month is December in any time zone. */
const NOW = Date.UTC(2026, 11, 15, 6, 30);
const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 6, 30);

let repos: Repositories;
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<{ id: string }>(path).set(id, d)));
const doc = async (path: string, id: string) => (await repos.docs<{ id: string } & Record<string, unknown>>(path).get(id))!;

beforeEach(async () => {
  repos = createMemoryRepositories();
  await put("users", {
    o1: { name: "Meena", phone: "+919111111111", role: "owner", trialEndsAt: NOW + 90 * DAY, plan: { tier: "MULTI", activeUntil: NOW + 30 * DAY } },
    o2: { name: "Arjun", role: "owner" },
  });
  await put("buildings", {
    bd1: {
      ownerId: "o1", name: "Sunrise PG", kind: "PG", city: "Bengaluru", locality: "Koramangala", gender: "FEMALE", food: true,
      createdAt: day(2026, 9, 1), members: { c1: "caretaker" }, memberNames: { c1: "Ravi" }, memberEmails: ["new@example.com"], teamUntil: NOW + 30 * DAY,
      floors: [{ floor: 1, rooms: 2 }],
    },
    bd2: { ownerId: "o2", name: "Lake View Flats", kind: "FLATS", city: "Pune", locality: "Baner", createdAt: day(2026, 11, 1) },
  });
  await put("units", {
    // Room 101: bed A taken by Tara, bed B live online, bed C free and not online.
    u1: { ownerId: "o1", buildingId: "bd1", floor: 1, number: "101", type: "PG_HOSTEL", rent: 7000,
          beds: { A: { tenancyId: "ty1" }, B: { toLet: true }, C: {} }, listingId: "p1" },
    // Room 102: one bed, Kiran.
    u2: { ownerId: "o1", buildingId: "bd1", floor: 1, number: "102", type: "PG_HOSTEL", rent: 6000, beds: { A: { tenancyId: "ty2" } }, listingId: "p2" },
    u3: { ownerId: "o2", buildingId: "bd2", floor: 0, number: "1", type: "FLAT", rent: 20000, beds: { UNIT: {} } },
  });
  await put("tenancies", {
    // Joined in October: October and December paid, November unpaid. Uses the app.
    ty1: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "A", name: "Tara", phone: "+919222222222", rent: 7000, deposit: 14000,
           joinedAt: day(2026, 10, 3), createdAt: day(2026, 10, 3), leftAt: null, payments: { "202610": 7000, "202612": 7000 }, linkedUid: "t1" },
    // Joined in December, not paid yet, electricity share 300.
    ty2: { ownerId: "o1", buildingId: "bd1", unitId: "u2", bed: "A", name: "Kiran", phone: "+919333333333", rent: 6000, deposit: 6000,
           joinedAt: day(2026, 12, 2), createdAt: day(2026, 12, 2), leftAt: null, payments: {}, electricity: { "202612": 300 },
           notice: { date: day(2026, 12, 31), givenAt: day(2026, 12, 10), by: "TENANT", confirmed: false } },
    ty3: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "C", name: "Old One", phone: "+919444444444", rent: 6000, deposit: 0,
           joinedAt: day(2025, 1, 1), createdAt: day(2025, 1, 1), leftAt: day(2026, 6, 30), payments: {}, endReason: "MOVED_CITY" },
  });
  await put("complaints", {
    // Open and the tenant spoke last: waiting for the owner.
    k1: { ownerId: "o1", buildingId: "bd1", unitId: "u1", tenancyId: "ty1", category: "PLUMBING", status: "OPEN", text: "Tap leaks", createdAt: day(2026, 12, 10), updatedAt: day(2026, 12, 10) },
    // In progress, the owner answered last.
    k2: { ownerId: "o1", buildingId: "bd1", unitId: "u2", tenancyId: "ty2", category: "WIFI", status: "IN_PROGRESS", lastBy: "OWNER", about: "CARETAKER", createdAt: day(2026, 12, 11), updatedAt: day(2026, 12, 12) },
    k3: { ownerId: "o1", buildingId: "bd1", unitId: "u1", tenancyId: "ty1", category: "FOOD", status: "RESOLVED", createdAt: day(2026, 11, 1), updatedAt: day(2026, 11, 2), resolvedAt: day(2026, 11, 2) },
  });
  await put("properties", {
    p1: { ownerId: "o1", unitId: "u1", name: "Sunrise PG, Room 101", type: "PG_HOSTEL", city: "Bengaluru", locality: "Koramangala", rent: 7000, status: "ACTIVE", expiresAt: NOW + 5 * DAY },
    p2: { ownerId: "o1", unitId: "u2", name: "Sunrise PG, Room 102", type: "PG_HOSTEL", city: "Bengaluru", locality: "Koramangala", rent: 6000, status: "ACTIVE",
          expiresAt: NOW + 5 * DAY, adminBlocked: true, adminBlockReason: "Photos are of another PG" },
  });
});

test("every building route refuses someone who isn't an admin", async () => {
  await expect(listBuildings(repos, stranger, { now: NOW })).rejects.toThrow("Admin access required.");
  await expect(getBuilding(repos, stranger, "bd1", { now: NOW })).rejects.toThrow("Admin access required.");
  await expect(blockBuildingListings(repos, stranger, "bd1", { reason: "x" }, { now: NOW })).rejects.toThrow("Admin access required.");
});

test("the list counts rooms, tenants, rent, complaints and listings as the owner's dashboard does", async () => {
  const { items, capped } = await listBuildings(repos, admin, { now: NOW });
  expect(capped).toBe(false);
  expect(items.map((b) => b.id)).toEqual(["bd2", "bd1"]); // newest first
  const sunrise = items[1];
  expect(sunrise).toMatchObject({
    name: "Sunrise PG", kind: "PG", city: "Bengaluru", locality: "Koramangala",
    ownerId: "o1", ownerName: "Meena", ownerPhone: "+919111111111", ownerRole: "owner",
    ownerPlan: { tier: "MULTI", activeUntil: NOW + 30 * DAY }, ownerTrialEndsAt: NOW + 90 * DAY,
    caretakers: 1, invites: 1,
    rooms: 2, spaces: 4, occupied: 2, toLet: 1, vacant: 1,
    staying: 2, onApp: 1,
    unpaidTenants: 2,
    // Tara owes November (7,000); Kiran owes December (6,000 + 300 electricity).
    unpaidAmount: 13300,
    expected: 7000 + 6300,
    collected: 7000,
    openComplaints: 2, waitingComplaints: 1,
    listings: 2, liveListings: 1, blockedListings: 1,
  });
});

test("the list can be narrowed to one owner", async () => {
  const { items } = await listBuildings(repos, admin, { owner: "o2", now: NOW });
  expect(items.map((b) => b.id)).toEqual(["bd2"]);
  expect(items[0]).toMatchObject({ rooms: 1, spaces: 1, staying: 0, listings: 0, unpaidAmount: 0 });
});

test("one building shows its rooms, current tenants, complaints (open first) and listings", async () => {
  const d = await getBuilding(repos, admin, "bd1", { now: NOW });
  expect(d.building).toMatchObject({ gender: "FEMALE", food: true, floors: [{ floor: 1, rooms: 2 }], month: "202612", pending: 6300, overdue: 7000 });
  expect(d.caretakers).toEqual([{ uid: "c1", name: "Ravi" }]);
  expect(d.invites).toEqual(["new@example.com"]);
  expect(d.rooms.map((r) => [r.name, r.spaces.map((s) => `${s.key}:${s.status}:${s.tenant ?? "-"}`)])).toEqual([
    ["Room 101", ["A:occupied:Tara", "B:toLet:-", "C:vacant:-"]],
    ["Room 102", ["A:occupied:Kiran"]],
  ]);
  expect(d.tenants.map((t) => [t.name, t.unit, t.unpaid])).toEqual([
    ["Kiran", "102", ["202612"]],
    ["Tara", "101", ["202611"]],
  ]);
  expect(d.tenants[0].notice).toEqual({ date: day(2026, 12, 31), byTenant: true, confirmed: false });
  expect(d.pastTenants).toBe(1);
  expect(d.complaints.map((c) => [c.id, c.waiting])).toEqual([["k2", false], ["k1", true], ["k3", false]]);
  expect(d.complaints[0]).toMatchObject({ category: "WIFI", aboutCaretaker: true, tenant: "Kiran", room: "Room 102" });
  expect(d.listings.map((l) => [l.id, l.adminBlocked])).toEqual([["p2", true], ["p1", false]]);
});

test("a building that doesn't exist is not found", async () => {
  await expect(getBuilding(repos, admin, "nope", { now: NOW })).rejects.toThrow("Building not found.");
});

test("blocking a building blocks its open listings and keeps an earlier block's reason", async () => {
  await expect(blockBuildingListings(repos, admin, "bd1", { reason: "  " }, { now: NOW })).rejects.toThrow("Give a reason the owner will read.");
  const r = await blockBuildingListings(repos, admin, "bd1", { reason: "Fake address reported by several tenants" }, { now: NOW });
  expect(r).toEqual({ blocked: 1, already: 1 });
  expect(await doc("properties", "p1")).toMatchObject({ adminBlocked: true, adminBlockReason: "Fake address reported by several tenants", status: "ACTIVE" });
  expect(await doc("properties", "p2")).toMatchObject({ adminBlocked: true, adminBlockReason: "Photos are of another PG" });
  // Never the Worker's fields.
  expect((await doc("properties", "p1")).adminBlockNotified).toBeUndefined();
  const log = await repos.docs<{ id: string; action: string; targetId: string }>("auditLog").query({ limit: 10 });
  expect(log.map((e) => `${e.action}:${e.targetId}`).sort()).toEqual(["building.block:bd1", "listing.block:p1"]);
  // The entry says how the building stood before: one of its two listings was blocked already.
  expect(log.find((e) => e.action === "building.block")).toMatchObject({ before: { listings: 2, blocked: 1 }, after: { listings: 1 } });
});

test("a building without listings can't be blocked this way", async () => {
  await expect(blockBuildingListings(repos, admin, "bd2", { reason: "Scam" }, { now: NOW })).rejects.toThrow("This building has no listings to block.");
});

test("a tenant record with no dates isn't counted as a tenant owing rent since 1970", async () => {
  await put("tenancies", { ghost: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "C", name: "No Dates", phone: "+919555555555", rent: 5000, deposit: 0, leftAt: null, payments: {} } });
  const { items } = await listBuildings(repos, admin, { now: NOW });
  expect(items.find((b) => b.id === "bd1")).toMatchObject({ staying: 2, unpaidTenants: 2, unpaidAmount: 13300 });
});
