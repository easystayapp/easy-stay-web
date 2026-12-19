import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { resetMemo } from "./memo";
import { platformAttention, platformOverview } from "./overview";

const NOW = new Date("2026-12-11T06:30:00Z"); // noon in India
const DAY = 86_400_000;
const admin = { ...makeAuth("a1"), admin: true };
let repos: Repositories;

type Raw = { id: string } & Record<string, unknown>;
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<Raw>(path).set(id, d)));

beforeEach(async () => {
  resetMemo();
  repos = createMemoryRepositories();
  const t = NOW.getTime();
  await put("users", {
    o1: { role: "owner", ownerRequestedAt: t - 30 * DAY, lastSignInAt: t - 30 * DAY, plan: { tier: "MULTI", activeUntil: t + 10 * DAY }, trialEndsAt: t + 5 * DAY },
    o2: { role: "admin", lastSignInAt: t - 2 * DAY, plan: { tier: "PREMIUM", activeUntil: t - DAY }, trialEndsAt: t + 40 * DAY },
    p1: { role: "pending", ownerRequestedAt: t - DAY, lastSignInAt: t - DAY },
    b1: { role: "blocked", lastSignInAt: t - 90 * DAY },
    s1: { lastSignInAt: t - 3 * DAY, createdAt: t - 300 * DAY },
  });
  await put("properties", {
    l1: { status: "ACTIVE", city: "Pune", publishedAt: t - DAY, expiresAt: t + 29 * DAY },
    l2: { status: "ACTIVE", city: "Pune", publishedAt: t - 20 * DAY },
    l3: { status: "ACTIVE", city: "Bengaluru", publishedAt: t - 20 * DAY },
    l4: { status: "PAUSED", city: "Pune", adminBlocked: true, publishedAt: t - 20 * DAY },
    l5: { status: "RENTED", city: "Pune", publishedAt: t - 20 * DAY },
    l6: { status: "EXPIRED", city: "Bengaluru", publishedAt: t - 20 * DAY, expiresAt: t - 2 * DAY },
  });
  await put("tenancies", {
    t1: { leftAt: null, linkedUid: "s1", createdAt: t - 2 * DAY, joinedAt: t - 2 * DAY },
    t2: { leftAt: null, linkedUid: null, createdAt: t, joinedAt: t },
    t3: { leftAt: t - DAY, linkedUid: "x", createdAt: t - 40 * DAY, joinedAt: t - 60 * DAY },
  });
  await put("planRequests", { o1: { tier: "MULTI" } });
  await put("reports", { "l1_s1": { status: "OPEN", createdAt: t - DAY }, "l2_s1": { status: "DONE", createdAt: t - 30 * DAY } });
  await put("visits", { v1: { status: "REQUESTED", createdAt: t }, v2: { status: "REQUESTED", createdAt: t - 3 * DAY }, v3: { status: "CANCELLED", createdAt: t - 3 * DAY } });
});

test("refuses anyone who is not an admin", async () => {
  await expect(platformOverview(repos, makeAuth("s1"), { now: NOW })).rejects.toThrow("Admin access required.");
});

test("counts people, listings, stays, plans and queues across EasyStay", async () => {
  const o = await platformOverview(repos, admin, { now: NOW, fresh: true });
  expect(o.days).toBe(7);
  expect(o.bucket).toBe("day");
  expect(o.people).toEqual({ users: 5, owners: 2, signedInInRange: 3, blocked: 1 });
  expect(o.listings).toEqual({ total: 6, live: 3, paused: 1, rented: 1, expired: 1, blocked: 1, postedInRange: 1 });
  expect(o.stays).toEqual({ total: 3, current: 2, linked: 1 });
  expect(o.plans).toEqual({ active: 1, trialsEndingThisMonth: 1 });
  expect(o.attention).toMatchObject({ ownerRequests: 1, planRequests: 1, openReports: 1, pendingVerifications: 0, openCases: 0, overdueCases: 0, takedownsOpen: 0 });
  expect(o.generatedAt).toBe(NOW.toISOString());
});

test("breaks listings down by status per city, busiest first, using the city name stored on listings", async () => {
  const o = await platformOverview(repos, admin, { now: NOW, fresh: true });
  const cities = await repos.content.listCities();
  const pune = cities.find((c) => c.name === "Pune");
  expect(o.cities[0]).toMatchObject({ label: pune!.label, name: "Pune", total: 4, live: 2, rented: 1, paused: 1, expired: 0 });
  expect(o.cities.find((c) => c.label === "Bengaluru")).toMatchObject({ total: 2, live: 1, rented: 0, paused: 0, expired: 1 });
  expect(o.cities.every((c, i, a) => i === 0 || (a[i - 1].live ?? 0) >= (c.live ?? 0))).toBe(true);
});

test("counts the last seven India-time days, oldest first, for the trend chart", async () => {
  const istMidnight10Dec = Date.UTC(2026, 11, 9, 18, 30);
  await put("properties", { late9: { publishedAt: istMidnight10Dec - 1 }, early10: { publishedAt: istMidnight10Dec } });
  const o = await platformOverview(repos, admin, { now: NOW, fresh: true });
  expect(o.trend.map((d) => d.day)).toEqual(["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
  expect(o.trend.map((d) => d.listingsPosted)).toEqual([0, 0, 0, 0, 1, 2, 0]);
  expect(o.trend.map((d) => d.tenantsAdded)).toEqual([0, 0, 0, 0, 1, 0, 1]);
  expect(o.trend.map((d) => d.ownerRequests)).toEqual([0, 0, 0, 0, 0, 1, 0]);
  expect(o.trend.map((d) => d.movedIn)).toEqual([0, 0, 0, 0, 1, 0, 1]);
  expect(o.trend.map((d) => d.movedOut)).toEqual([0, 0, 0, 0, 0, 1, 0]);
  expect(o.trend.map((d) => d.visitsBooked)).toEqual([0, 0, 0, 2, 0, 0, 1]);
  expect(o.trend.map((d) => d.listingsExpired)).toEqual([0, 0, 0, 0, 1, 0, 0]);
  expect(o.trend.map((d) => d.reportsFiled)).toEqual([0, 0, 0, 0, 0, 1, 0]);
});

test("serves the cached result for five minutes unless asked for a fresh count", async () => {
  await platformOverview(repos, admin, { now: NOW, fresh: true });
  await put("properties", { l7: { status: "ACTIVE" } });
  const later = new Date(NOW.getTime() + 4 * 60_000);
  expect((await platformOverview(repos, admin, { now: later })).listings.total).toBe(6);
  expect((await platformOverview(repos, admin, { now: later, fresh: true })).listings.total).toBe(7);
  const muchLater = new Date(NOW.getTime() + 10 * 60_000);
  await put("properties", { l8: { status: "ACTIVE" } });
  expect((await platformOverview(repos, admin, { now: muchLater })).listings.total).toBe(8);
});

test("a count that fails comes back as null instead of breaking the page", async () => {
  const broken: Repositories = {
    ...repos,
    docs: <T extends { id: string }>(path: string) => {
      const store = repos.docs<T>(path);
      return path === "tenancies" ? { ...store, count: () => Promise.reject(new Error("needs an index")) } : store;
    },
  };
  const o = await platformOverview(broken, admin, { now: NOW, fresh: true });
  expect(o.stays).toEqual({ total: null, current: null, linked: null });
  expect(o.trend.every((d) => d.tenantsAdded === null && d.movedIn === null && d.movedOut === null)).toBe(true);
  expect(o.trend.every((d) => d.ownerRequests !== null)).toBe(true);
  expect(o.listings.live).toBe(3);
});

test("the windowed figures follow the range asked for", async () => {
  const month = await platformOverview(repos, admin, { now: NOW, days: 28 });
  expect(month.days).toBe(28);
  expect(month.people.signedInInRange).toBe(3); // o1 signed in 30 days ago, b1 90 days ago
  expect(month.listings.postedInRange).toBe(6);
  const quarter = await platformOverview(repos, admin, { now: NOW, days: 90 });
  expect(quarter.people.signedInInRange).toBe(5); // o1 too, and b1, exactly 90 days back
  expect(quarter.listings.postedInRange).toBe(6);
});

test("28 days is one trend point a day; 90 days is 13 weeks, the last ending today", async () => {
  const month = await platformOverview(repos, admin, { now: NOW, days: 28 });
  expect(month.bucket).toBe("day");
  expect(month.trend).toHaveLength(28);
  expect(month.trend[0].day).toBe("2026-11-14");
  expect(month.trend.at(-1)!.day).toBe("2026-12-11");
  // l2–l6 went up 20 days ago (21 Nov in India), l1 yesterday.
  expect(month.trend.find((d) => d.day === "2026-11-21")!.listingsPosted).toBe(5);

  const quarter = await platformOverview(repos, admin, { now: NOW, days: 90 });
  expect(quarter.bucket).toBe("week");
  expect(quarter.trend).toHaveLength(13);
  expect(quarter.trend.at(-1)!.day).toBe("2026-12-05"); // 5–11 Dec
  expect(quarter.trend[0].day).toBe("2026-09-12");
  expect(quarter.trend.at(-1)!.listingsPosted).toBe(1);
  expect(quarter.trend.reduce((n, w) => n + (w.listingsPosted ?? 0), 0)).toBe(6);
  expect(quarter.trend.at(-1)!.visitsBooked).toBe(3);
});

test("each range is cached on its own; the queues are recounted every 30 seconds", async () => {
  const first = await platformOverview(repos, admin, { now: NOW, days: 7 });
  await put("properties", { l7: { status: "ACTIVE", publishedAt: NOW.getTime() } });
  await put("planRequests", { o2: { tier: "PREMIUM" } });
  const soon = new Date(NOW.getTime() + 20_000);
  expect((await platformOverview(repos, admin, { now: soon, days: 7 })).listings.total).toBe(first.listings.total);
  expect((await platformOverview(repos, admin, { now: soon, days: 7 })).attention.planRequests).toBe(1);
  // 28 days was never counted, so it counts now.
  expect((await platformOverview(repos, admin, { now: soon, days: 28 })).listings.total).toBe(7);
  const later = new Date(NOW.getTime() + 60_000);
  const seven = await platformOverview(repos, admin, { now: later, days: 7 });
  expect([seven.listings.total, seven.attention.planRequests]).toEqual([6, 2]);
});

test("callers arriving together share one count", async () => {
  let calls = 0;
  const counting: Repositories = {
    ...repos,
    docs: <T extends { id: string }>(path: string) => {
      const store = repos.docs<T>(path);
      return { ...store, count: (w?: Parameters<typeof store.count>[0]) => (calls++, store.count(w)) };
    },
  };
  const [a, b] = await Promise.all([platformOverview(counting, admin, { now: NOW }), platformOverview(counting, admin, { now: NOW })]);
  expect(a).toEqual(b);
  const once = calls;
  await platformOverview(counting, admin, { now: NOW, fresh: true });
  expect(calls).toBe(once * 2);
});

test("the attention counts alone match the overview's, and refuse non-admins", async () => {
  await expect(platformAttention(repos, makeAuth("s1"), { now: NOW })).rejects.toThrow("Admin access required.");
  const a = await platformAttention(repos, admin, { now: NOW, fresh: true });
  const o = await platformOverview(repos, admin, { now: NOW, fresh: true });
  expect(a.attention).toEqual(o.attention);
  expect(a.queuesCapped).toBe(false);
});
