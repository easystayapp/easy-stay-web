import { expect, test } from "vitest";
import type { AdminAttention } from "@/types/api";
import { SECTIONS, isActive, lookupActions, lookupValue, paletteScore, queueBadges, safeNext } from "./nav";

const attention = (o: Partial<AdminAttention> = {}): AdminAttention => ({
  ownerRequests: 0, planRequests: 0, openReports: 0, pendingVerifications: 0, openCases: 0, overdueCases: 0, takedownsOpen: 0, ...o,
});

test("each queue page shows its own count, and only when something is waiting", () => {
  const b = queueBadges(attention({ ownerRequests: 1, openReports: 4, pendingVerifications: 0, planRequests: null }), false);
  expect(b["/owner-requests"]).toEqual({ text: "1", urgent: false });
  expect(b["/reports"]).toEqual({ text: "4", urgent: false });
  expect(b["/verifications"]).toBeUndefined();
  expect(b["/plan-requests"]).toBeUndefined();
});

test("grievances turn urgent when any are overdue or a takedown is open", () => {
  expect(queueBadges(attention({ openCases: 3 }), false)["/cases"]).toEqual({ text: "3", urgent: false });
  expect(queueBadges(attention({ openCases: 3, overdueCases: 1 }), false)["/cases"]).toEqual({ text: "3", urgent: true });
  expect(queueBadges(attention({ openCases: 0, takedownsOpen: 2 }), false)["/cases"]).toEqual({ text: "2", urgent: true });
});

test("web queues that stopped counting at 100 show 99+", () => {
  expect(queueBadges(attention({ pendingVerifications: 100 }), true)["/verifications"]?.text).toBe("99+");
  expect(queueBadges(attention({ ownerRequests: 250 }), false)["/owner-requests"]?.text).toBe("99+");
});

test("overview is active only on the home page; other items match their section", () => {
  expect(isActive("/", "/")).toBe(true);
  expect(isActive("/users", "/")).toBe(false);
  expect(isActive("/users", "/users")).toBe(true);
  expect(isActive("/users-archive", "/users")).toBe(false);
});

test("palette lookups: email and phone find a user, a bare id opens a user or a listing", () => {
  expect(lookupActions("")).toEqual([]);
  expect(lookupActions(" asha@example.com ")).toEqual([{ label: "Find user asha@example.com", href: "/users?q=asha%40example.com" }]);
  expect(lookupActions("+91 98765 43210")).toEqual([{ label: "Find user +91 98765 43210", href: "/users?q=%2B91%2098765%2043210" }]);
  expect(lookupActions("ljJI093sVxpiYjCqzp4J")).toEqual([
    { label: "Open listing ljJI093sVxpiYjCqzp4J", href: "/listings?id=ljJI093sVxpiYjCqzp4J" },
    { label: "Open user ljJI093sVxpiYjCqzp4J", href: "/users?uid=ljJI093sVxpiYjCqzp4J" },
    { label: "Open property ljJI093sVxpiYjCqzp4J", href: "/buildings/ljJI093sVxpiYjCqzp4J" },
  ]);
  expect(lookupActions("Asha Rao")).toEqual([{ label: "Find user named Asha Rao", href: "/users?q=Asha%20Rao" }]);
  expect(lookupActions("ow")).toEqual([]);
});

test("each area of EasyStay has its own section, and no page is listed twice", () => {
  const hrefs = (title: string) => SECTIONS.find((s) => s.title === title)?.items.map((i) => i.href);
  expect(hrefs("Owners")).toEqual(["/owners", "/owner-requests", "/verifications"]);
  expect(hrefs("Properties")).toEqual(["/field", "/qr", "/listings", "/buildings"]);
  expect(hrefs("Tenants & visits")).toEqual(["/tenants", "/tenants/moved-out", "/visits"]);
  expect(hrefs("Plans & money")).toEqual(["/plan-requests", "/revenue", "/plans", "/plan-features"]);
  const all = SECTIONS.flatMap((s) => s.items.map((i) => i.href));
  expect(new Set(all).size).toBe(all.length);
  for (const s of SECTIONS) expect(s.items.length).toBeLessThanOrEqual(5);
});

test("a nested page lights up only its own item, not its parent", () => {
  expect(isActive("/tenants/moved-out", "/tenants/moved-out")).toBe(true);
  expect(isActive("/tenants/moved-out", "/tenants")).toBe(false);
  expect(isActive("/tenants", "/tenants")).toBe(true);
});

test("signing in returns to a page of the console and nowhere else", () => {
  expect(safeNext("/qr/abcdefghjk")).toBe("/qr/abcdefghjk");
  for (const bad of [null, "", "//evil.example", "/\\evil.example", "https://evil.example", "/login?next=/x"]) expect(safeNext(bad)).toBe("/");
});

test("a look-up always matches what was typed, and ranks after a page that matches", () => {
  // cmdk hides a row that scores 0 and lists groups by their best score, highest first.
  const page = (score: number) => () => score;
  const [lookup] = lookupActions("ravi@gmail.com");
  expect(paletteScore(lookupValue(lookup.href), page(0))).toBeGreaterThan(0); // its value never contains the query
  expect(paletteScore("Users", page(0))).toBe(0);
  expect(paletteScore("FAQs", page(0.4))).toBe(0.4);
  expect(paletteScore(lookupValue(lookupActions("faq")[0].href), page(0))).toBeLessThan(paletteScore("FAQs", page(0.4)));
});
