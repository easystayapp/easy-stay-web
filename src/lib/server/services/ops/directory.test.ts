import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { LIST_LIMIT, USERS_LIMIT, listOwners, listTenancies, listUsers } from "./directory";

const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
/** 15 Dec 2026, 12:00 IST. */
const NOW = Date.UTC(2026, 11, 15, 6, 30);
/** Midnight IST on the given day (month is 1-based). */
const ist = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - 5.5 * 3_600_000;

let repos: Repositories;
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<{ id: string }>(path).set(id, d)));

beforeEach(async () => {
  repos = createMemoryRepositories();
  await put("users", {
    o1: { name: "Meena", phone: "+919111111111", role: "owner", plan: { tier: "PREMIUM", activeUntil: NOW + 10 * DAY } },
    o2: { name: "Arjun", role: "admin" },
    b1: { name: "Blocked Bala", role: "blocked" },
    r1: { name: "Rejected Rita", role: "rejected" },
    p1: { name: "Pending Priya", role: "pending" },
    s1: { name: "Seeker Sam" },
    t1: { name: "Tara (account)" },
  });
  await put("buildings", { bd1: { ownerId: "o1", name: "Sunrise PG" } });
  await put("units", { u1: { ownerId: "o1", buildingId: "bd1", number: "101" } });
  await put("tenancies", {
    // Joined 3 Oct: Oct paid, Nov and Dec unpaid. Uses the app, gave notice.
    ty1: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "A", name: "Tara", phone: "+919222222222", rent: 7000, deposit: 14000,
           joinedAt: ist(2026, 10, 3), createdAt: ist(2026, 10, 3), leftAt: null, payments: { "202610": 7000 }, linkedUid: "t1",
           notice: { date: ist(2026, 12, 31), givenAt: ist(2026, 12, 1), by: "TENANT", confirmed: false } },
    // Added in December for a stay that began in 2025: only December counts. Due day set to 5.
    ty2: { ownerId: "o2", buildingId: "gone", unitId: "gone", bed: "B", name: "Kiran", phone: "+919333333333", rent: 5000, deposit: 0,
           joinedAt: ist(2025, 6, 20), createdAt: ist(2026, 12, 2), leftAt: null, payments: {}, dueDay: 5 },
    ty3: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "C", name: "Old One", phone: "+919444444444", rent: 6000, deposit: 6000,
           joinedAt: ist(2025, 1, 1), createdAt: ist(2025, 1, 1), leftAt: ist(2026, 6, 30), payments: {}, endReason: "MOVED_CITY" },
    ty4: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "D", name: "Older One", phone: "+919555555555", rent: 6000, deposit: 0,
           joinedAt: ist(2024, 1, 1), createdAt: ist(2024, 1, 1), leftAt: ist(2025, 3, 31), payments: {} },
  });
});

test("the owner and tenant lists refuse someone who isn't an admin", async () => {
  await expect(listUsers(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(listOwners(repos, stranger, "approved")).rejects.toThrow("Admin access required.");
  await expect(listTenancies(repos, stranger, "current")).rejects.toThrow("Admin access required.");
});

test("approved owners are role owner or admin, by name", async () => {
  const { items, capped } = await listOwners(repos, admin, "approved");
  expect(items.map((u) => u.id)).toEqual(["o2", "o1"]);
  expect(items[1].plan).toEqual({ tier: "PREMIUM", activeUntil: NOW + 10 * DAY });
  expect(capped).toBe(false);
});

test("blocked and not-approved owners are listed on their own", async () => {
  expect((await listOwners(repos, admin, "blocked")).items.map((u) => u.id)).toEqual(["b1"]);
  expect((await listOwners(repos, admin, "rejected")).items.map((u) => u.id)).toEqual(["r1"]);
});

test("an unknown owner status is refused", async () => {
  await expect(listOwners(repos, admin, "pending")).rejects.toThrow("Choose approved, blocked or rejected.");
});

test("current stays show the owner, the place, rent due day and the months not yet paid", async () => {
  const { items } = await listTenancies(repos, admin, "current", { now: NOW });
  expect(items.map((t) => t.id).sort()).toEqual(["ty1", "ty2"]);
  const tara = items.find((t) => t.id === "ty1")!;
  expect(tara).toMatchObject({
    name: "Tara", phone: "+919222222222", ownerId: "o1", ownerName: "Meena", buildingId: "bd1", building: "Sunrise PG", unit: "101", bed: "A",
    rent: 7000, deposit: 14000, dueDay: 3, linkedUid: "t1", leftAt: null,
    notice: { date: ist(2026, 12, 31), byTenant: true, confirmed: false },
  });
  expect(tara.unpaid).toEqual(["202612", "202611"]);
  const kiran = items.find((t) => t.id === "ty2")!;
  expect(kiran).toMatchObject({ ownerName: "Arjun", buildingId: null, building: null, unit: null, dueDay: 5, linkedUid: null, notice: null });
  expect(kiran.unpaid).toEqual(["202612"]);
});

test("moved-out stays come newest first, with why they left and nothing owed", async () => {
  const { items } = await listTenancies(repos, admin, "past", { now: NOW });
  expect(items.map((t) => t.id)).toEqual(["ty3", "ty4"]);
  expect(items[0]).toMatchObject({ leftAt: ist(2026, 6, 30), endReason: "MOVED_CITY", unpaid: [], notice: null });
});

test("an unknown stay status is refused", async () => {
  await expect(listTenancies(repos, admin, "all")).rejects.toThrow("Choose current or past.");
});

test(`lists stop at ${LIST_LIMIT} and say so`, async () => {
  const many: Record<string, Record<string, unknown>> = {};
  for (let i = 0; i <= LIST_LIMIT; i++) many[`x${i}`] = { name: `Owner ${i}`, role: "owner" };
  await put("users", many);
  const { items, capped } = await listOwners(repos, admin, "approved");
  expect(items).toHaveLength(LIST_LIMIT);
  expect(capped).toBe(true);
});

test("all users lists every account, seekers included, newest first, with sign-in and ban", async () => {
  await put("users", {
    n1: { name: "New Nisha", createdAt: NOW - DAY, lastSignInAt: NOW },
    n2: { name: "App Arun", lastSignInAt: NOW - 3 * DAY },
  });
  await put("userMeta", { n1: { banned: true }, s1: { banned: false } });
  const { items, capped } = await listUsers(repos, admin);
  expect(items).toHaveLength(9);
  expect(capped).toBe(false);
  expect(items.slice(0, 2).map((u) => u.id)).toEqual(["n1", "n2"]);
  expect(items[0]).toMatchObject({ name: "New Nisha", role: null, joinedAt: NOW - DAY, lastSignInAt: NOW, banned: true });
  // No createdAt (an app-made account): joined is its first known sign-in.
  expect(items[1]).toMatchObject({ joinedAt: NOW - 3 * DAY, banned: false });
  expect(items.find((u) => u.id === "s1")).toMatchObject({ role: null, joinedAt: null, lastSignInAt: null, banned: false });
  expect(items.find((u) => u.id === "o1")?.plan).toEqual({ tier: "PREMIUM", activeUntil: NOW + 10 * DAY });
});

test("all users says when there are more accounts than it reads", async () => {
  await put("users", Object.fromEntries(Array.from({ length: USERS_LIMIT }, (_, i) => [`x${i}`, { name: `X${i}` }])));
  const { items, capped } = await listUsers(repos, admin);
  expect(items).toHaveLength(USERS_LIMIT);
  expect(capped).toBe(true);
});

test("all users says when there are too many buildings to work out every caretaker", async () => {
  const { ALL_MAX } = await import("./access");
  expect((await listUsers(repos, admin)).rolesCapped).toBe(false);
  await put("buildings", Object.fromEntries(Array.from({ length: ALL_MAX + 1 }, (_, i) => [`bx${i}`, { ownerId: "o1", name: `B${i}` }])));
  const { rolesCapped, capped } = await listUsers(repos, admin);
  expect(rolesCapped).toBe(true);
  expect(capped).toBe(false); // every account is still listed
});

test("all users shows five roles: seeker, tenant, caretaker, owner and super admin", async () => {
  await put("users", {
    sa1: { name: "Flag Admin", superAdmin: true },
    ma1: { name: "Meta Admin", role: "owner" },
    x9: { name: "Former Tenant" },
    k1: { name: "Kavya", role: "rejected" },
  });
  await put("userMeta", { ma1: { admin: true } });
  await put("buildings", { bd1: { ownerId: "o1", name: "Sunrise PG", teamUntil: NOW + DAY, members: { o1: "owner", k1: "caretaker" } } });
  // x9 stayed once but moved out: a seeker again.
  await put("tenancies", { ty9: { ownerId: "o1", buildingId: "bd1", name: "Former", rent: 1, deposit: 0, joinedAt: 1, leftAt: 2, linkedUid: "x9" } });
  const access = Object.fromEntries((await listUsers(repos, admin)).items.map((u) => [u.id, u.access]));
  expect(access).toMatchObject({
    sa1: "superAdmin", // users.superAdmin
    ma1: "superAdmin", // userMeta.admin wins over being an owner
    o1: "owner",
    o2: "owner", // role "admin": an owner who gets admin alerts
    b1: "owner", // a blocked owner is still an owner, shown with a tag
    t1: "tenant", // linked to a current stay
    k1: "caretaker", // listed on someone else's building; a declined owner request doesn't change that
    p1: "seeker", // an owner request is not a role
    r1: "seeker",
    s1: "seeker",
    x9: "seeker",
  });
});

test("roles can be worked out for a few people at a time", async () => {
  const { accessFacts, accessOf } = await import("./access");
  await put("userMeta", { s1: { admin: true } });
  const facts = await accessFacts(repos, ["t1", "s1", "p1"]);
  expect(accessOf({ id: "t1" }, facts)).toBe("tenant");
  expect(accessOf({ id: "s1" }, facts)).toBe("superAdmin");
  expect(accessOf({ id: "p1", role: "pending" }, facts)).toBe("seeker");
});

test("caretakers come from buildings.members on someone else's building, paused or not", async () => {
  await put("users", {
    c1: { name: "Chitra" },
    c2: { name: "Pavan" },
    c3: { name: "Bhanu" },
    c4: { name: "Gita" },
    c5: { name: "Sunil", role: "pending" },
  });
  await put("buildings", {
    // c1 works here; o2, an approved owner, caretakes too. memberNames keeps Gita, who was removed.
    bd2: { ownerId: "o1", name: "Lake PG", teamUntil: NOW + DAY, members: { o1: "owner", c1: "caretaker", c3: "caretaker", o2: "caretaker" }, memberNames: { c4: "Gita" } },
    // Never had a plan for caretakers (no teamUntil): paused. c1 still works at bd2, so isn't paused.
    bd3: { ownerId: "o2", name: "Hill PG", members: { o2: "owner", c1: "caretaker", c2: "caretaker" } },
    bd4: { ownerId: "o1", name: "Old PG", teamUntil: NOW - DAY, members: { c2: "caretaker" } },
    // Listed on their own building only: that's not caretaking.
    bd5: { ownerId: "c5", name: "Own PG", teamUntil: NOW + DAY, members: { c5: "caretaker" } },
  });
  // c3 was linked to a stay before tenants and caretakers were kept apart.
  await put("tenancies", { ty5: { ownerId: "o2", buildingId: "bd3", name: "Bhanu", rent: 1, deposit: 0, joinedAt: 1, leftAt: null, linkedUid: "c3" } });
  const rows = Object.fromEntries((await listUsers(repos, admin, { now: NOW })).items.map((u) => [u.id, u]));
  const flags = (caretakerPaused: boolean, alsoTenant: boolean, alsoCaretaker: boolean) => ({ caretakerPaused, alsoTenant, alsoCaretaker });
  expect(rows.c1).toMatchObject({ access: "caretaker", ...flags(false, false, false) });
  expect(rows.c2).toMatchObject({ access: "caretaker", ...flags(true, false, false) });
  expect(rows.c3).toMatchObject({ access: "caretaker", ...flags(false, true, false) });
  expect(rows.o2).toMatchObject({ access: "owner", ...flags(false, false, true) });
  expect(rows.c4).toMatchObject({ access: "seeker", ...flags(false, false, false) });
  expect(rows.c5).toMatchObject({ access: "seeker", ...flags(false, false, false) });
  expect(rows.t1).toMatchObject({ access: "tenant", ...flags(false, false, false) });
  expect(rows.o1).toMatchObject({ access: "owner", ...flags(false, false, false) });
});

test("caretakers are found the same way for a few people, whatever their uid looks like", async () => {
  const { accessFacts, accessOf } = await import("./access");
  await put("buildings", {
    bd2: { ownerId: "o1", teamUntil: NOW - DAY, members: { "9digit": "caretaker", s1: "caretaker" } },
    bd3: { ownerId: "o2", teamUntil: NOW + DAY, members: { s1: "caretaker", "odd.uid": "caretaker" } },
  });
  // A uid that starts with a digit is queried as members.<uid>.
  const few = await accessFacts(repos, ["9digit", "s1", "t1"], { now: NOW });
  expect(accessOf({ id: "9digit" }, few)).toBe("caretaker");
  expect(few.paused.has("9digit")).toBe(true);
  expect(accessOf({ id: "s1" }, few)).toBe("caretaker");
  expect(few.paused.has("s1")).toBe(false);
  expect([...few.caretaking.get("s1")!].map((b) => b.id).sort()).toEqual(["bd2", "bd3"]);
  expect(accessOf({ id: "t1" }, few)).toBe("tenant");
  // A dot can't go in a field path, so this one is found by reading the buildings.
  const odd = await accessFacts(repos, ["odd.uid"], { now: NOW });
  expect(accessOf({ id: "odd.uid" }, odd)).toBe("caretaker");
});
