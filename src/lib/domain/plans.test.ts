import { expect, test } from "vitest";
import { planActiveUntil, PLAN_PRICE } from "./plans";

const IST = (iso: string) => new Date(`${iso}T00:00:00+05:30`).getTime();
const NOW = new Date("2026-12-11T06:30:00Z").getTime(); // 11 Dec, noon in India

test("prices are per month in whole rupees", () => {
  expect(PLAN_PRICE).toEqual({ PREMIUM: 499, MULTI: 999 });
});

test("a new plan runs from today, ending at 00:00 India time", () => {
  expect(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: NOW })).toBe(IST("2027-01-11"));
  expect(planActiveUntil({ current: null, tier: "MULTI", months: 3, now: NOW })).toBe(IST("2027-03-11"));
});

test("a renewal of the same plan adds the months to an end date still in the future", () => {
  const current = { tier: "PREMIUM" as const, activeUntil: IST("2027-01-05") };
  expect(planActiveUntil({ current, tier: "PREMIUM", months: 2, now: NOW })).toBe(IST("2027-03-05"));
});

test("a lapsed plan, or a change of plan, starts again from today", () => {
  expect(planActiveUntil({ current: { tier: "PREMIUM", activeUntil: IST("2026-12-01") }, tier: "PREMIUM", months: 1, now: NOW })).toBe(IST("2027-01-11"));
  expect(planActiveUntil({ current: { tier: "PREMIUM", activeUntil: IST("2027-01-05") }, tier: "MULTI", months: 1, now: NOW })).toBe(IST("2027-01-11"));
});

test("month ends clamp the way a calendar does", () => {
  const jan31 = new Date("2027-01-31T06:30:00Z").getTime();
  expect(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: jan31 })).toBe(IST("2027-02-28"));
});
