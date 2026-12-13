import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { financialYear, istMonth, revenueReport } from "./revenue";

const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
/** 15 Dec 2026, 12:00 India time. */
const NOW = Date.UTC(2026, 11, 15, 6, 30);
/** 00:00 India time on a date, the way the activation form saves paidOn. */
const ist = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - 5.5 * 3_600_000;

let repos: Repositories;
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<{ id: string }>(path).set(id, d)));
const pay = (uid: string, tier: string, amount: number, paidOn: number, months = 1) => ({
  uid, tier, months, amount, utr: `UTR${amount}`, paidOn, activeUntil: paidOn + months * 30 * DAY, by: "a1", at: paidOn + 3_600_000,
});

beforeEach(async () => {
  repos = createMemoryRepositories();
  await put("users", {
    a1: { name: "Asha (team)", email: "team@example.com", role: "seeker" },
    // Multi-user for 3 months at ₹2,997: ₹999 a month. Ends in 10 days.
    o1: { name: "Meena", phone: "+919111111111", role: "owner", plan: { tier: "MULTI", activeUntil: NOW + 10 * DAY, amount: 2997, months: 3, paidOn: ist(2026, 9, 25) } },
    // Premium for a year, ends in 200 days. Paid ₹4,990 for 12 months.
    o2: { name: "Arjun", phone: "+919222222222", role: "owner", plan: { tier: "PREMIUM", activeUntil: NOW + 200 * DAY, amount: 4990, months: 12 } },
    // Premium activated by an older console: no amount kept.
    o3: { name: "Old Plan", role: "owner", plan: { tier: "PREMIUM", activeUntil: NOW + 40 * DAY } },
    // Ended 5 days ago, not renewed; asked again in the app.
    o4: { name: "Lapsed", role: "owner", plan: { tier: "PREMIUM", activeUntil: NOW - 5 * DAY, amount: 499, months: 1 } },
    // Ended 40 days ago: too long ago for the list.
    o5: { name: "Long Gone", role: "owner", plan: { tier: "PREMIUM", activeUntil: NOW - 40 * DAY } },
    // Free premium ends in 10 days, no paid plan.
    o6: { name: "Trial Ending", phone: "+919666666666", role: "owner", trialEndsAt: NOW + 10 * DAY },
    // Free premium ends in 12 days, but a paid plan carries on after it.
    o7: { name: "Converted", role: "owner", trialEndsAt: NOW + 12 * DAY, plan: { tier: "PREMIUM", activeUntil: NOW + 60 * DAY, amount: 998, months: 2 } },
    // Not an owner: not a prospect.
    s1: { name: "Seeker", role: "seeker", trialEndsAt: NOW + 5 * DAY },
    // The next free premium after the 30 days.
    o8: { name: "Later", role: "owner", trialEndsAt: NOW + 90 * DAY },
  });
  await put("planRequests", { o4: { tier: "PREMIUM", createdAt: NOW - DAY }, o6: { tier: "MULTI", createdAt: NOW - DAY } });
  await put("planPayments", {
    p1: pay("o1", "MULTI", 2997, ist(2026, 9, 25), 3),
    // 00:00 IST on 1 December is still 30 November in UTC: it belongs to December.
    p2: pay("o2", "PREMIUM", 4990, ist(2026, 12, 1), 12),
    p3: pay("o7", "PREMIUM", 998, ist(2026, 12, 10), 2),
    p4: pay("o4", "PREMIUM", 499, ist(2026, 11, 15)),
    // Before the financial year (April) but inside the 12 months.
    p5: pay("o3", "PREMIUM", 499, ist(2026, 2, 3)),
    // A plan given free still shows as a record.
    p6: pay("o5", "PREMIUM", 0, ist(2026, 11, 2)),
    // December 2025: before the 12 months.
    p7: pay("o5", "PREMIUM", 499, ist(2025, 12, 20)),
  });
});

test("only admins can read revenue", async () => {
  await expect(revenueReport(repos, stranger, { now: NOW })).rejects.toMatchObject({ code: "forbidden" });
});

test("months and financial years are counted in India time", () => {
  expect(istMonth(ist(2026, 12, 1)).key).toBe("2026-12");
  expect(istMonth(ist(2026, 12, 1) - 1).key).toBe("2026-11");
  expect(istMonth(NOW, -11).key).toBe("2026-01");
  expect(financialYear(ist(2027, 3, 31)).label).toBe("FY 2026–27");
  expect(financialYear(ist(2027, 4, 1))).toEqual({ label: "FY 2027–28", start: ist(2027, 4, 1) });
});

test("money is added up by the month it was paid and by plan", async () => {
  const r = await revenueReport(repos, admin, { now: NOW });
  expect(r.months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  const month = (key: string) => r.months.find((m) => m.month === key)!;
  expect(month("2026-12")).toMatchObject({ premium: 4990 + 998, multi: 0, payments: 2 });
  expect(month("2026-11")).toMatchObject({ premium: 499, multi: 0, payments: 2 });
  expect(month("2026-09")).toMatchObject({ premium: 0, multi: 2997, payments: 1 });
  expect(month("2026-02")).toMatchObject({ premium: 499, payments: 1 });

  expect(r.thisMonth).toEqual({ label: "December", total: 5988, payments: 2 });
  expect(r.lastMonth).toEqual({ label: "November", total: 499, payments: 2 });
  expect(r.financialYear).toEqual({ label: "FY 2026–27", total: 5988 + 499 + 2997, payments: 5 });
  expect(r.twelveMonths).toEqual({ total: 5988 + 499 + 2997 + 499, payments: 6 });
});

test("the ledger lists the 12 months newest first, with names", async () => {
  const r = await revenueReport(repos, admin, { now: NOW });
  expect(r.payments.map((p) => p.id)).toEqual(["p3", "p2", "p4", "p6", "p1", "p5"]);
  expect(r.payments[0]).toMatchObject({ uid: "o7", ownerName: "Converted", tier: "PREMIUM", months: 2, amount: 998, utr: "UTR998", byName: "Asha (team)" });
  expect(r.payments.find((p) => p.id === "p1")).toMatchObject({ ownerPhone: "+919111111111" });
  expect(r.capped).toBe(false);
});

test("active plans by tier, with what they bring in a month", async () => {
  const r = await revenueReport(repos, admin, { now: NOW });
  const tier = (t: string) => r.active.find((a) => a.tier === t)!;
  expect(tier("MULTI")).toMatchObject({ label: "Multi-user", owners: 1, monthly: 999, unpriced: 0, notStarted: 0 });
  // Arjun 4990/12 = 415.83 + Converted 998/2 = 499; Old Plan has no amount.
  expect(tier("PREMIUM")).toMatchObject({ owners: 3, monthly: 915, unpriced: 1, notStarted: 1 });
});

test("renewals: plans ending in 30 days and plans that ended in the last 30", async () => {
  const r = await revenueReport(repos, admin, { now: NOW });
  expect(r.ending.map((h) => h.uid)).toEqual(["o1"]);
  expect(r.ending[0]).toMatchObject({ tier: "MULTI", lastAmount: 2997, lastMonths: 3, lastPaidOn: ist(2026, 9, 25), asked: null });
  expect(r.ended.map((h) => h.uid)).toEqual(["o4"]);
  expect(r.ended[0]).toMatchObject({ asked: "PREMIUM" });
});

test("free premium ending: owners without a paid plan, and when the next one ends", async () => {
  const r = await revenueReport(repos, admin, { now: NOW });
  expect(r.trials).toEqual([{ uid: "o6", name: "Trial Ending", phone: "+919666666666", role: "owner", trialEndsAt: NOW + 10 * DAY, asked: "MULTI" }]);
  expect(r.nextTrialEnd).toBe(NOW + 90 * DAY);
});
