import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { userDetail } from "./people";
import { activatePlan, changePlanEnd } from "./plans";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 6, 30);
const ist = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - 5.5 * 3_600_000;
const UNTIL = ist(2027, 3, 15);
const PLAN = { tier: "MULTI", activeUntil: UNTIL, amount: 2997, utr: "UTR1", paidOn: ist(2026, 12, 15), months: 3, activatedAt: NOW - DAY };

let repos: Repositories;
const user = async () => (await repos.docs<Raw>("users").get("o1"))!;
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).sort((a, b) => Number(a.at) - Number(b.at));

beforeEach(async () => {
  repos = createMemoryRepositories();
  await repos.docs<Raw>("users").set("a1", { name: "Asha (team)", role: "seeker" });
  await repos.docs<Raw>("users").set("o1", { name: "Meena", role: "owner", trialEndsAt: ist(2026, 12, 1), planNotified: UNTIL, plan: PLAN });
  await repos.docs<Raw>("users").set("o2", { name: "No Plan", role: "owner" });
  await repos.docs<Raw>("buildings").set("b1", { ownerId: "o1", name: "Sunrise PG", members: { c1: "caretaker", o1: "owner" }, teamUntil: UNTIL });
  await repos.docs<Raw>("buildings").set("b2", { ownerId: "o1", name: "Lake View", members: { c1: "caretaker", c2: "caretaker" }, teamUntil: ist(2026, 12, 1) });
});

test("only admins can change plan dates", async () => {
  await expect(changePlanEnd(repos, stranger, "o1", { activeUntil: ist(2027, 4, 15), reason: "goodwill", seenUntil: UNTIL }, { now: NOW })).rejects.toMatchObject({ code: "forbidden" });
});

test("a new end date changes only activeUntil, keeps the payment notes and planNotified, and is audited", async () => {
  const to = ist(2027, 2, 15);
  await expect(changePlanEnd(repos, admin, "o1", { activeUntil: to, reason: "Activated 3 months, paid for 2", seenUntil: UNTIL }, { now: NOW })).resolves.toEqual({ ok: true, activeUntil: to });
  const u = await user();
  expect(u.plan).toEqual({ ...PLAN, activeUntil: to, lastChange: { at: NOW, by: "a1", reason: "Activated 3 months, paid for 2", from: UNTIL, to } });
  // The Worker's own marker is left alone: it sees the new date differs and tells the owner.
  expect(u.planNotified).toBe(UNTIL);
  expect((await audits()).at(-1)).toMatchObject({
    action: "plan.dates", targetType: "user", targetId: "o1", before: { tier: "MULTI", activeUntil: UNTIL }, after: { tier: "MULTI", activeUntil: to }, note: "Activated 3 months, paid for 2",
  });
});

test("ending now sets activeUntil to now", async () => {
  await changePlanEnd(repos, admin, "o1", { endNow: true, reason: "Refunded", seenUntil: UNTIL }, { now: NOW });
  expect((await user()).plan).toMatchObject({ tier: "MULTI", activeUntil: NOW });
  expect((await audits()).at(-1)).toMatchObject({ action: "plan.end", after: { activeUntil: NOW } });
  await expect(changePlanEnd(repos, admin, "o1", { endNow: true, reason: "Refunded", seenUntil: NOW }, { now: NOW + 1 })).rejects.toThrow("already ended");
  // An ended plan can be given a new end date again.
  await changePlanEnd(repos, admin, "o1", { activeUntil: ist(2027, 1, 15), reason: "Refund reversed", seenUntil: NOW }, { now: NOW + 1 });
  expect((await user()).plan).toMatchObject({ activeUntil: ist(2027, 1, 15) });
});

test("refused: no reason, a past or far date, the same date, no paid plan, a stale form", async () => {
  const body = { activeUntil: ist(2027, 4, 15), reason: "goodwill", seenUntil: UNTIL };
  await expect(changePlanEnd(repos, admin, "o1", { ...body, reason: "" }, { now: NOW })).rejects.toMatchObject({ details: { reason: "required" } });
  await expect(changePlanEnd(repos, admin, "o1", { ...body, activeUntil: ist(2026, 12, 15) }, { now: NOW })).rejects.toMatchObject({ details: { activeUntil: "invalid" } });
  await expect(changePlanEnd(repos, admin, "o1", { ...body, activeUntil: NOW + 6 * 366 * DAY }, { now: NOW })).rejects.toThrow("five years");
  await expect(changePlanEnd(repos, admin, "o1", { ...body, activeUntil: UNTIL }, { now: NOW })).rejects.toThrow("already the plan’s end date");
  await expect(changePlanEnd(repos, admin, "o1", { ...body, seenUntil: undefined }, { now: NOW })).rejects.toThrow("Reload");
  await expect(changePlanEnd(repos, admin, "o2", { ...body, seenUntil: 0 }, { now: NOW })).rejects.toMatchObject({ code: "not_eligible" });
  await expect(changePlanEnd(repos, admin, "nope", body, { now: NOW })).rejects.toMatchObject({ code: "not_found" });
  await changePlanEnd(repos, admin, "o1", body, { now: NOW });
  await expect(changePlanEnd(repos, admin, "o1", { ...body, activeUntil: ist(2027, 5, 15) }, { now: NOW })).rejects.toMatchObject({ code: "conflict" });
  expect((await user()).plan).toMatchObject({ activeUntil: ist(2027, 4, 15) });
});

test("the user page shows the last change; the next activation replaces it and counts from the new date", async () => {
  const to = ist(2027, 2, 15);
  await changePlanEnd(repos, admin, "o1", { activeUntil: to, reason: "Wrong months", seenUntil: UNTIL }, { now: NOW });
  const d = await userDetail(repos, admin, "o1");
  expect(d.user.plan).toEqual({ tier: "MULTI", activeUntil: to });
  expect(d.planChange).toEqual({ at: NOW, by: "a1", byName: "Asha (team)", reason: "Wrong months", from: UNTIL, to });
  // Caretaker access is read from the buildings as the Worker left it (not yet moved to the new date).
  expect(d.team).toEqual({ caretakers: 2, until: UNTIL });

  // A renewal adds to the date the team set, and the activation form's seen date must be the new one.
  await expect(activatePlan(repos, admin, "o1", { tier: "MULTI", months: 1, amount: 999, paidOn: Date.now(), renewal: true, seenUntil: UNTIL, seenActivatedAt: NOW - DAY })).rejects.toMatchObject({ code: "conflict" });
  const r = await activatePlan(repos, admin, "o1", { tier: "MULTI", months: 1, amount: 999, paidOn: Date.now(), renewal: true, seenUntil: to, seenActivatedAt: NOW - DAY });
  expect(r.activeUntil).toBe(ist(2027, 3, 15));
  expect((await userDetail(repos, admin, "o1")).planChange).toBeNull();
});
