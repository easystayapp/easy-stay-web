/**
 * Payments & revenue for the admin console: what owners paid for plans, month by month,
 * who holds a plan now, whose plan or free premium is about to end.
 *
 * Read-only (corrections are in payments.ts). Every figure comes from what the team recorded when activating a plan
 * (planPayments, written by `activatePlan`) and from users.plan / users.trialEndsAt.
 * Money is counted on the day it was paid (`paidOn`, India time), not spread over the
 * months it buys. A voided record is still listed but counts towards no total. Each query has one range filter and orders on that same field, which
 * Firestore serves from its single-field indexes.
 */
import { PLAN_LABEL, PLAN_TIERS, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlanHolder, AdminRevenue, AdminRevenueMonth, AdminRevenuePayment, AdminTrialHolder } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { requireAdmin } from "./guard";
import { historyOf } from "./payments";
import { ms, planOf, str, usersRaw, type Raw } from "./team-shared";

const IST_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
/** How far ahead (and back) the renewal and trial lists look. */
export const SOON_DAYS = 30;
/** The months the chart and the ledger cover, this one included. */
export const MONTHS = 12;
/** A read never stops at the doc store's default of 50; past this many the page says the list is cut short. */
const MAX_ROWS = 5000;
const isOwner = (u: Raw | null | undefined) => typeof u?.role === "string" && ["owner", "admin"].includes(u.role.toLowerCase());

/** The India-time calendar month `months` after the one `at` falls in: its "YYYY-MM" key and [start, end) in epoch ms. */
export function istMonth(at: number, months = 0) {
  const d = new Date(at + IST_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const start = Date.UTC(y, m, 1) - IST_MS;
  const end = Date.UTC(y, m + 1, 1) - IST_MS;
  return { key: new Date(start + IST_MS).toISOString().slice(0, 7), start, end };
}

/** The Indian financial year (1 April to 31 March) `at` falls in, India time. */
export function financialYear(at: number) {
  const d = new Date(at + IST_MS);
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return { label: `FY ${y}–${String((y + 1) % 100).padStart(2, "0")}`, start: Date.UTC(y, 3, 1) - IST_MS };
}

type Notes = { amount: number | null; months: number | null; paidOn: number | null };

/**
 * What the latest payment bought: the rupees and the months. Read from its planPayments record, so a
 * correction shows (a voided one counts as no amount); when there is no record, from the notes the
 * console kept on users.plan when it activated the plan.
 */
function planNotes(u: Raw, records: Map<string, Raw>): Notes {
  const p = (u.plan && typeof u.plan === "object" ? u.plan : {}) as Record<string, unknown>;
  const record = records.get(activationId(u) ?? "");
  if (record) {
    const months = Number(record.months);
    return record.voided === true
      ? { amount: null, months: null, paidOn: null }
      : { amount: Number(record.amount ?? 0), months: months > 0 ? months : null, paidOn: ms(record.paidOn) };
  }
  const amount = typeof p.amount === "number" && p.amount >= 0 ? p.amount : null;
  const months = typeof p.months === "number" && p.months > 0 ? p.months : null;
  return { amount, months, paidOn: ms(p.paidOn) };
}

/** The planPayments id of the activation users.plan came from (`activatePlan` names it `${activatedAt}_${uid}`). */
function activationId(u: Raw) {
  const at = ms((u.plan as Record<string, unknown> | undefined)?.activatedAt);
  return at === null ? null : `${at}_${u.id}`;
}

const tierOf = (v: unknown): PlanTier | null => (PLAN_TIERS.includes(v as PlanTier) ? (v as PlanTier) : null);

function holder(u: Raw, requests: Map<string, Raw>, records: Map<string, Raw>): AdminPlanHolder {
  const p = planOf(u)!;
  const notes = planNotes(u, records);
  return {
    uid: u.id,
    name: str(u.name) ?? "",
    phone: str(u.phone),
    role: str(u.role),
    tier: p.tier,
    activeUntil: p.activeUntil,
    lastAmount: notes.amount,
    lastMonths: notes.months,
    lastPaidOn: notes.paidOn,
    asked: str(requests.get(u.id)?.tier),
  };
}

export async function revenueReport(repos: Repositories, auth: AuthUser, { now = Date.now() }: { now?: number } = {}): Promise<AdminRevenue> {
  await requireAdmin(repos, auth);
  const months = Array.from({ length: MONTHS }, (_, i) => istMonth(now, i - (MONTHS - 1)));
  const from = months[0].start;
  const fy = financialYear(now);
  const users = usersRaw(repos);

  const [paid, running, lapsed, trialRows, laterTrial] = await Promise.all([
    repos.docs<Raw>("planPayments").query({ where: [["paidOn", ">=", from]], orderBy: ["paidOn", "desc"], limit: MAX_ROWS }),
    users.query({ where: [["plan.activeUntil", ">", now]], orderBy: ["plan.activeUntil", "asc"], limit: MAX_ROWS }),
    users.query({ where: [["plan.activeUntil", ">", now - SOON_DAYS * DAY_MS], ["plan.activeUntil", "<=", now]], orderBy: ["plan.activeUntil", "desc"], limit: 500 }),
    users.query({ where: [["trialEndsAt", ">=", now], ["trialEndsAt", "<", now + SOON_DAYS * DAY_MS]], orderBy: ["trialEndsAt", "asc"], limit: 500 }),
    users.query({ where: [["trialEndsAt", ">=", now + SOON_DAYS * DAY_MS]], orderBy: ["trialEndsAt", "asc"], limit: 1 }),
  ]);

  /* ------------------------------------------------------------ payments */

  const known = new Map<string, Raw>([...running, ...lapsed, ...trialRows].map((u) => [u.id, u]));
  const wanted = [...new Set(paid.flatMap((p) => [String(p.uid ?? ""), String(p.by ?? ""), ...historyOf(p).map((h) => String(h.by ?? ""))]))].filter((id) => id && !known.has(id));
  for (const u of await users.getMany(wanted)) known.set(u.id, u);

  const nameOf = (uid: string) => str(known.get(uid)?.name) ?? str(known.get(uid)?.email);
  const payments: AdminRevenuePayment[] = paid.map((p) => {
    const uid = String(p.uid ?? "");
    const by = String(p.by ?? "");
    const owner = known.get(uid);
    return {
      id: p.id,
      uid,
      ownerName: str(owner?.name),
      ownerPhone: str(owner?.phone),
      tier: String(p.tier ?? ""),
      months: Number(p.months ?? 0),
      amount: Number(p.amount ?? 0),
      utr: str(p.utr),
      paidOn: ms(p.paidOn) ?? 0,
      activeUntil: ms(p.activeUntil) ?? 0,
      by,
      byName: nameOf(by),
      at: ms(p.at) ?? 0,
      voided: p.voided === true,
      history: historyOf(p).map((h) => ({
        kind: h.kind,
        at: ms(h.at) ?? 0,
        by: String(h.by ?? ""),
        byName: nameOf(String(h.by ?? "")),
        reason: String(h.reason ?? ""),
        before: h.before ?? null,
        after: h.after ?? null,
      })),
    };
  });

  const byMonth = new Map<string, AdminRevenueMonth>(months.map((m) => [m.key, { month: m.key, start: m.start, premium: 0, multi: 0, other: 0, payments: 0 }]));
  const counted = payments.filter((p) => !p.voided);
  for (const p of counted) {
    const row = byMonth.get(istMonth(p.paidOn).key);
    if (!row) continue; // paid on a date after this month: a typo, still listed in the ledger
    row.payments += 1;
    if (p.tier === "PREMIUM") row.premium += p.amount;
    else if (p.tier === "MULTI") row.multi += p.amount;
    else row.other += p.amount;
  }
  const monthRows = [...byMonth.values()];
  const sum = (rows: AdminRevenuePayment[]) => ({ total: rows.reduce((a, p) => a + p.amount, 0), payments: rows.length });
  const within = (start: number, end: number) => counted.filter((p) => p.paidOn >= start && p.paidOn < end);
  const thisMonth = months[MONTHS - 1];
  const lastMonth = months[MONTHS - 2];

  /* --------------------------------------------------------------- plans */

  const holders = running.filter((u) => planOf(u) && tierOf(planOf(u)!.tier));
  const endedRows = lapsed.filter((u) => planOf(u) && tierOf(planOf(u)!.tier));
  const inLedger = new Map(paid.map((p) => [p.id, p]));
  const missing = [...holders, ...endedRows].map(activationId).filter((id): id is string => !!id && !inLedger.has(id));
  const records = new Map([...inLedger, ...(await repos.docs<Raw>("planPayments").getMany(missing)).map((p) => [p.id, p] as const)]);
  const active = PLAN_TIERS.map((tier) => {
    const rows = holders.filter((u) => planOf(u)!.tier === tier);
    const priced = rows.map((u) => planNotes(u, records)).filter((n) => n.amount !== null && n.months !== null);
    return {
      tier,
      label: PLAN_LABEL[tier],
      owners: rows.length,
      // What each owner's latest payment works out to a month, added up. Owners whose plan has no amount recorded are left out.
      monthly: Math.round(priced.reduce((a, n) => a + n.amount! / n.months!, 0)),
      unpriced: rows.length - priced.length,
      // Paid during the free premium: counted here, but the paid months only start when it ends.
      notStarted: rows.filter((u) => (ms(u.trialEndsAt) ?? 0) > now).length,
    };
  });

  const soon = now + SOON_DAYS * DAY_MS;
  const endingRows = holders.filter((u) => planOf(u)!.activeUntil <= soon);
  // A plan that lapsed is only "ended" (endedRows) if nothing replaced it: activating again moves activeUntil forward, out of that range.
  const trials = trialRows.filter((u) => isOwner(u) && !(planOf(u) && planOf(u)!.activeUntil > now));
  const requests = new Map((await repos.docs<Raw>("planRequests").getMany([...new Set([...endingRows, ...endedRows, ...trials].map((u) => u.id))])).map((r) => [r.id, r]));

  return {
    now,
    months: monthRows,
    thisMonth: { label: new Date(thisMonth.start + IST_MS).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" }), ...sum(within(thisMonth.start, thisMonth.end)) },
    lastMonth: { label: new Date(lastMonth.start + IST_MS).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" }), ...sum(within(lastMonth.start, lastMonth.end)) },
    financialYear: { label: fy.label, ...sum(within(fy.start, thisMonth.end)) },
    twelveMonths: sum(within(from, thisMonth.end)),
    active,
    ending: endingRows.map((u) => holder(u, requests, records)),
    ended: endedRows.map((u) => holder(u, requests, records)),
    trials: trials.map(
      (u): AdminTrialHolder => ({
        uid: u.id,
        name: str(u.name) ?? "",
        phone: str(u.phone),
        role: str(u.role),
        trialEndsAt: ms(u.trialEndsAt)!,
        asked: str(requests.get(u.id)?.tier),
      }),
    ),
    nextTrialEnd: ms(laterTrial[0]?.trialEndsAt),
    payments,
    capped: paid.length >= MAX_ROWS || running.length >= MAX_ROWS,
  };
}
