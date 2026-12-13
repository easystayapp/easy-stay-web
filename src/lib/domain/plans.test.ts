import { expect, test } from "vitest";
import { LAUNCH_AT, PLAN_PRICE, planActiveUntil, planChange, planRequestState, trialEndOf } from "./plans";

const IST = (iso: string) => new Date(`${iso}T00:00:00+05:30`).getTime();
const NOW = new Date("2026-12-11T06:30:00Z").getTime(); // 11 Dec, noon in India
/** The free premium ran out a while ago. */
const OVER = IST("2026-06-01");
const TRIAL = IST("2027-07-01");

test("prices are per month in whole rupees", () => {
  expect(PLAN_PRICE).toEqual({ PREMIUM: 499, MULTI: 999 });
});

test("the free premium ends when the Worker said, or 6 months from now and never before 1 Jul 2027", () => {
  expect(trialEndOf(IST("2027-03-05"), NOW)).toBe(IST("2027-03-05"));
  expect(LAUNCH_AT).toBe(IST("2027-01-01"));
  expect(trialEndOf(null, NOW)).toBe(IST("2027-07-01"));
  const feb = new Date("2027-02-10T06:30:00Z").getTime();
  expect(trialEndOf(null, feb)).toBe(new Date("2027-08-10T06:30:00Z").getTime());
});

test("trial over: a new plan runs from today, ending at 00:00 India time", () => {
  expect(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER })).toBe(IST("2027-01-11"));
  expect(planActiveUntil({ current: null, tier: "MULTI", months: 3, now: NOW, trialEnd: OVER })).toBe(IST("2027-03-11"));
  expect(planChange({ current: null, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER })).toMatchObject({ from: "today", startsAt: NOW, replaces: null, caretakersPausedAt: null });
});

test("trial running: paid months start when the free premium ends, not today", () => {
  const c = planChange({ current: null, tier: "PREMIUM", months: 1, now: NOW, trialEnd: TRIAL });
  expect(c).toMatchObject({ activeUntil: IST("2027-08-01"), from: "trialEnd", startsAt: TRIAL });
  expect(planActiveUntil({ current: null, tier: "MULTI", months: 6, now: NOW, trialEnd: TRIAL })).toBe(IST("2028-01-01"));
  // A trial that ends in the afternoon: the plan still ends at 00:00 on the same date a month on.
  expect(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: NOW, trialEnd: IST("2027-06-14") + 15 * 3_600_000 })).toBe(IST("2027-07-14"));
});

test("renewal after the trial adds the months to an end date still in the future", () => {
  const current = { tier: "PREMIUM", activeUntil: IST("2027-01-05") };
  const c = planChange({ current, tier: "PREMIUM", months: 2, now: NOW, trialEnd: OVER });
  expect(c).toMatchObject({ activeUntil: IST("2027-03-05"), from: "renewal", replaces: null });
});

test("renewal inside the trial counts from whichever ends later: the plan or the free premium", () => {
  // A plan that was used up under the trial (ends before it): the new months start at the trial's end.
  expect(planChange({ current: { tier: "PREMIUM", activeUntil: IST("2027-01-12") }, tier: "PREMIUM", months: 1, now: NOW, trialEnd: TRIAL })).toMatchObject({ activeUntil: IST("2027-08-01"), from: "trialEnd" });
  // A plan already running past the trial: the months go on its end.
  expect(planChange({ current: { tier: "PREMIUM", activeUntil: IST("2027-08-01") }, tier: "PREMIUM", months: 2, now: NOW, trialEnd: TRIAL })).toMatchObject({ activeUntil: IST("2027-10-01"), from: "renewal" });
});

test("a lapsed plan starts again from today", () => {
  expect(planActiveUntil({ current: { tier: "PREMIUM", activeUntil: IST("2026-12-01") }, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER })).toBe(IST("2027-01-11"));
});

test("a change of plan overwrites the running one from today, and says what is lost", () => {
  const multi = { tier: "MULTI", activeUntil: IST("2027-03-12") };
  const down = planChange({ current: multi, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER });
  expect(down).toMatchObject({ activeUntil: IST("2027-01-11"), from: "today", replaces: multi, caretakersPausedAt: NOW });
  // While the free premium runs, caretakers keep working until it ends.
  expect(planChange({ current: multi, tier: "PREMIUM", months: 1, now: NOW, trialEnd: TRIAL }).caretakersPausedAt).toBe(TRIAL);

  const up = planChange({ current: { tier: "PREMIUM", activeUntil: IST("2027-01-05") }, tier: "MULTI", months: 1, now: NOW, trialEnd: OVER });
  expect(up).toMatchObject({ activeUntil: IST("2027-01-11"), replaces: { tier: "PREMIUM", activeUntil: IST("2027-01-05") }, caretakersPausedAt: null });
  // A plan that already ended, or a tier that isn't ours, is not "replaced".
  expect(planChange({ current: { tier: "MULTI", activeUntil: NOW - 1 }, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER }).replaces).toBeNull();
  expect(planChange({ current: { tier: "GOLD", activeUntil: NOW + 1 }, tier: "PREMIUM", months: 1, now: NOW, trialEnd: OVER }).replaces).toBeNull();
});

test("month ends clamp the way a calendar does", () => {
  const jan31 = new Date("2027-01-31T06:30:00Z").getTime();
  expect(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: jan31, trialEnd: OVER })).toBe(IST("2027-02-28"));
});

test("a request is clearing once the plan covers it and ends later than when the owner asked (the Worker's rule)", () => {
  const asked = { tier: "PREMIUM", createdAt: NOW - 3_600_000, before: IST("2027-01-05") };
  const plan = (tier: string, activeUntil: number, activatedAt: number | null = null) => ({ tier, activeUntil, activatedAt });
  expect(planRequestState(asked, null, NOW)).toBe("waiting");
  expect(planRequestState(asked, plan("PREMIUM", IST("2027-01-05")), NOW)).toBe("waiting"); // the plan they already had
  expect(planRequestState(asked, plan("PREMIUM", IST("2027-02-05")), NOW)).toBe("clearing"); // also when activated in the Firebase console
  expect(planRequestState(asked, plan("MULTI", IST("2027-02-05")), NOW)).toBe("clearing"); // Multi-user covers Premium
  expect(planRequestState({ ...asked, tier: "MULTI" }, plan("PREMIUM", IST("2027-02-05"), NOW), NOW)).toBe("waiting"); // Premium doesn't cover Multi-user
  expect(planRequestState({ ...asked, before: null }, plan("PREMIUM", NOW - 1, NOW - 5), NOW)).toBe("waiting"); // ended
});

test("a switch to a plan that ends sooner is activated, but the Worker won't clear the request", () => {
  const asked = { tier: "PREMIUM", createdAt: NOW - 3_600_000, before: IST("2027-03-12") };
  expect(planRequestState(asked, { tier: "PREMIUM", activeUntil: IST("2027-01-11"), activatedAt: NOW - 60_000 }, NOW)).toBe("activated");
  // Activated before they asked: still waiting for the team.
  expect(planRequestState(asked, { tier: "PREMIUM", activeUntil: IST("2027-01-11"), activatedAt: NOW - 7_200_000 }, NOW)).toBe("waiting");
});
