import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { correctPayment, setPaymentVoid } from "./payments";
import { revenueReport } from "./revenue";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const other = { ...makeAuth("a2"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 6, 30);
const ist = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - 5.5 * 3_600_000;
const AT = ist(2026, 12, 2) + 3_600_000;
const ID = `${AT}_o1`;

let repos: Repositories;
const record = async () => (await repos.docs<Raw>("planPayments").get(ID))!;
const user = async () => (await repos.docs<Raw>("users").get("o1"))!;
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).sort((a, b) => Number(a.at) - Number(b.at));

beforeEach(async () => {
  repos = createMemoryRepositories();
  const plan = { tier: "PREMIUM", activeUntil: NOW + 25 * DAY, amount: 4990, utr: "UTR1", paidOn: ist(2026, 12, 2), months: 12, activatedAt: AT };
  await repos.docs<Raw>("users").set("o1", { name: "Meena", role: "owner", plan });
  await repos.docs<Raw>("planPayments").set(ID, { uid: "o1", tier: "PREMIUM", months: 12, amount: 4990, utr: "UTR1", paidOn: ist(2026, 12, 2), activeUntil: NOW + 25 * DAY, by: "a1", at: AT });
});

test("only admins can correct or void", async () => {
  await expect(correctPayment(repos, stranger, ID, { amount: 499, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "forbidden" });
  await expect(setPaymentVoid(repos, stranger, ID, { void: true, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "forbidden" });
});

test("a correction changes only the record, keeps what it was, and is audited", async () => {
  const planBefore = (await user()).plan;
  await correctPayment(repos, admin, ID, { amount: 4900, utr: " UTR9 ", paidOn: ist(2026, 12, 1), reason: "Bank statement says ₹4,900 on 1 Dec", seen: 0 }, { now: NOW });
  const r = await record();
  expect(r).toMatchObject({ amount: 4900, utr: "UTR9", paidOn: ist(2026, 12, 1), tier: "PREMIUM", months: 12, activeUntil: NOW + 25 * DAY });
  expect(r.history).toEqual([
    { kind: "correct", at: NOW, by: "a1", reason: "Bank statement says ₹4,900 on 1 Dec", before: { amount: 4990, utr: "UTR1", paidOn: ist(2026, 12, 2) }, after: { amount: 4900, utr: "UTR9", paidOn: ist(2026, 12, 1) } },
  ]);
  // The owner's plan is never touched.
  expect((await user()).plan).toEqual(planBefore);
  expect((await audits()).at(-1)).toMatchObject({ action: "payment.correct", targetType: "planPayment", targetId: ID, before: { amount: 4990 }, after: { amount: 4900 }, note: "Bank statement says ₹4,900 on 1 Dec" });
});

test("only the fields that differ are recorded; no change, no reason, a bad value or a future date is refused", async () => {
  await expect(correctPayment(repos, admin, ID, { amount: 4990, utr: "UTR1", reason: "same", seen: 0 }, { now: NOW })).rejects.toThrow("Nothing changed");
  await expect(correctPayment(repos, admin, ID, { amount: 499, reason: " ", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "invalid_input", details: { reason: "required" } });
  await expect(correctPayment(repos, admin, ID, { amount: 4.5, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ details: { amount: "invalid" } });
  await expect(correctPayment(repos, admin, ID, { paidOn: NOW + 3 * DAY, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ details: { paidOn: "future" } });
  await expect(correctPayment(repos, admin, ID, { amount: 499, reason: "typo" }, { now: NOW })).rejects.toThrow("Reload");
  await correctPayment(repos, admin, ID, { amount: 4990, utr: "", reason: "UTR was for another payment", seen: 0 }, { now: NOW });
  expect((await record()).history).toEqual([expect.objectContaining({ before: { utr: "UTR1" }, after: { utr: null } })]);
  expect((await record()).utr).toBeNull();
});

test("two people fixing the same record: the second sees it changed", async () => {
  await correctPayment(repos, admin, ID, { amount: 4900, reason: "typo", seen: 0 }, { now: NOW });
  await expect(correctPayment(repos, other, ID, { amount: 4000, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "conflict" });
  await expect(setPaymentVoid(repos, other, ID, { void: true, reason: "dup", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "conflict" });
  await expect(correctPayment(repos, admin, "nope", { amount: 1, reason: "typo", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "not_found" });
});

test("void and restore: kept, listed, counted in no total, plan untouched", async () => {
  const planBefore = (await user()).plan;
  await setPaymentVoid(repos, admin, ID, { void: true, reason: "Recorded twice", seen: 0 }, { now: NOW });
  expect(await record()).toMatchObject({ voided: true, amount: 4990, history: [{ kind: "void", at: NOW, by: "a1", reason: "Recorded twice" }] });
  expect((await user()).plan).toEqual(planBefore);
  await expect(setPaymentVoid(repos, admin, ID, { void: true, reason: "again", seen: 1 }, { now: NOW })).rejects.toThrow("already voided");
  await expect(correctPayment(repos, admin, ID, { amount: 1, reason: "typo", seen: 1 }, { now: NOW })).rejects.toThrow("Restore it first");

  let r = await revenueReport(repos, admin, { now: NOW });
  expect(r.payments).toEqual([expect.objectContaining({ id: ID, voided: true, history: [expect.objectContaining({ kind: "void", reason: "Recorded twice" })] })]);
  expect(r.thisMonth).toMatchObject({ total: 0, payments: 0 });
  expect(r.months.at(-1)).toMatchObject({ premium: 0, payments: 0 });
  // The plan is still running, but its payment no longer prices it.
  expect(r.active.find((a) => a.tier === "PREMIUM")).toMatchObject({ owners: 1, monthly: 0, unpriced: 1 });
  expect(r.ending[0]).toMatchObject({ lastAmount: null });

  await expect(setPaymentVoid(repos, admin, ID, { void: false, reason: "It was real", seen: 0 }, { now: NOW })).rejects.toMatchObject({ code: "conflict" });
  await setPaymentVoid(repos, admin, ID, { void: false, reason: "It was real", seen: 1 }, { now: NOW + 1 });
  r = await revenueReport(repos, admin, { now: NOW + 1 });
  expect(r.thisMonth).toMatchObject({ total: 4990, payments: 1 });
  expect((await audits()).map((a) => a.action)).toEqual(["payment.void", "payment.restore"]);
  await expect(setPaymentVoid(repos, admin, ID, { void: false, reason: "again", seen: 2 }, { now: NOW })).rejects.toThrow("isn't voided");
});

test("a corrected amount is what the report adds up and shows as last paid", async () => {
  await correctPayment(repos, admin, ID, { amount: 2400, reason: "Half was a refund", seen: 0 }, { now: NOW });
  const r = await revenueReport(repos, admin, { now: NOW });
  expect(r.thisMonth.total).toBe(2400);
  expect(r.active.find((a) => a.tier === "PREMIUM")).toMatchObject({ monthly: 200, unpriced: 0 });
  expect(r.ending[0]).toMatchObject({ lastAmount: 2400, lastMonths: 12 });
  expect(r.payments[0].history[0]).toMatchObject({ kind: "correct", byName: null, before: { amount: 4990 }, after: { amount: 2400 } });
});
