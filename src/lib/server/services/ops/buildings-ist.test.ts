import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { getBuilding, listBuildings } from "./buildings";

/**
 * The server runs on UTC; rent months are India's. Between midnight and 05:30 IST on the 1st the
 * two calendars are in different months, which is when this page used to disagree with the
 * tenants directory.
 */
const admin = { ...makeAuth("a1"), admin: true };
const ist = (iso: string) => new Date(`${iso}+05:30`).getTime();
// 01:00 on 1 January 2027 in India: still 31 December, 19:30, in UTC.
const NOW = ist("2027-01-01T01:00:00");
const zone = process.env.TZ;
let repos: Repositories;
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<{ id: string }>(path).set(id, d)));

beforeAll(() => {
  process.env.TZ = "UTC";
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

beforeEach(async () => {
  repos = createMemoryRepositories();
  await put("users", { o1: { name: "Meena", role: "owner" } });
  await put("buildings", { bd1: { ownerId: "o1", name: "Sunrise PG", kind: "PG", city: "Bengaluru", locality: "Koramangala", createdAt: ist("2026-09-01T12:00:00") } });
  await put("units", {
    u1: { ownerId: "o1", buildingId: "bd1", floor: 1, number: "101", type: "PG_HOSTEL", rent: 7000, beds: { A: { tenancyId: "ty1" }, B: { tenancyId: "ty2" } } },
  });
  await put("tenancies", {
    // Paid up to December: on 1 January she owes January, and nothing else.
    ty1: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "A", name: "Tara", rent: 7000, deposit: 0,
           joinedAt: ist("2026-10-03T12:00:00"), createdAt: ist("2026-10-03T12:00:00"), leftAt: null, payments: { "202610": 7000, "202611": 7000, "202612": 7000 } },
    // Moved in at 01:00 on 1 December in India (30 November in UTC): his first month is December.
    ty2: { ownerId: "o1", buildingId: "bd1", unitId: "u1", bed: "B", name: "Kiran", rent: 6000, deposit: 0,
           joinedAt: ist("2026-12-01T01:00:00"), createdAt: ist("2026-12-01T01:00:00"), leftAt: null, payments: { "202612": 6000 } },
  });
});

test("the clock really is the server's: UTC, where it is still December", () => {
  expect(new Date(NOW).getTimezoneOffset()).toBe(0);
  expect(new Date(NOW).getMonth()).toBe(11);
});

test("at 01:00 on the 1st in India, the month that is unpaid is the new one", async () => {
  const { items } = await listBuildings(repos, admin, { now: NOW });
  expect(items[0]).toMatchObject({ staying: 2, unpaidTenants: 2, unpaidAmount: 13000, expected: 13000, collected: 0 });

  const d = await getBuilding(repos, admin, "bd1", { now: NOW });
  expect(d.building).toMatchObject({ month: "202701", pending: 13000, overdue: 0 });
  const byName = Object.fromEntries(d.tenants.map((t) => [t.name, t]));
  expect(byName.Tara).toMatchObject({ unpaid: ["202701"], dueDay: 3, joinedAt: ist("2026-10-03T12:00:00") });
  // Not November, which he never lived there; and his rent day is the 1st, the day he moved in.
  expect(byName.Kiran).toMatchObject({ unpaid: ["202701"], dueDay: 1, joinedAt: ist("2026-12-01T01:00:00") });
});
