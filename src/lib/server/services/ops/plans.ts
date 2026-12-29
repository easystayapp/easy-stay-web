/** Plan requests and activation (admin guide §4.4). */
import { DomainError } from "@/lib/domain/errors";
import { PLAN_LABEL, PLAN_REPEAT_MS, PLAN_TIERS, planChange, planRequestState, trialEndOf, type PlanChange, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlan, AdminPlanContext, AdminPlanRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { planById } from "@/lib/domain/plan-catalog";
import { freshPlanCatalog } from "../plan-catalog";
import { audit, auditOp, requireAdmin } from "./guard";
import { ms, planOf, str, text, usersRaw, withoutId, type Raw } from "./team-shared";

/** Only a verified owner has a plan (`role` owner, or admin: an owner who also gets the team's alerts). */
const isOwner = (u: Raw) => typeof u.role === "string" && ["owner", "admin"].includes(u.role.toLowerCase());
/** The notes this console keeps on users.plan about its latest activation (the app reads only tier and activeUntil). */
const planNotes = (u: Raw | null) => (u?.plan && typeof u.plan === "object" ? (u.plan as Record<string, unknown>) : {});
const dateIN = (at: number) => new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const payments = (repos: Repositories) => repos.docs<Raw>("planPayments");
/** One record per activation: the moment it was activated (kept on users.plan) and whose it is. */
const paymentId = (at: number, uid: string) => `${at}_${uid}`;
/** Its audit entry is named the same way, so saving an activation's record twice never logs it twice. */
const activationAuditId = (at: number, uid: string) => `${at}_plan_${uid}`;

const DAY_MS = 86_400_000;
/** The paid date may be "tomorrow" on the server's clock while it is still today in India; never later. */
const PAID_ON_AHEAD_MS = DAY_MS;
/** A payment entered late is still a recent one. */
const PAID_ON_BACK_MS = 2 * 365 * DAY_MS;

interface Activation {
  uid: string;
  /** users.plan.activatedAt: what names the record. */
  at: number;
  tier: string;
  months: number;
  amount: number;
  utr: string | null;
  paidOn: number;
  activeUntil: number;
  by: string;
  bought: { planId: string; planName: string } | null;
}

/**
 * The payment record and the audit entry of one activation, in one write: both are saved or
 * neither is, and both ids come from the activation, so a second save changes nothing.
 */
async function recordActivation(repos: Repositories, a: Activation, log: { before: unknown; note: string | null }) {
  const { uid, at, by, bought, tier, ...paid } = a;
  await repos.batch([
    { op: "set", path: "planPayments", id: paymentId(at, uid), data: { uid, tier, ...(bought ?? {}), ...paid, by, at } },
    auditOp(
      { actorId: by, action: "plan.activate", targetType: "user", targetId: uid, before: log.before, after: { tier, planId: bought?.planId ?? null, activeUntil: a.activeUntil }, note: log.note },
      activationAuditId(at, uid),
    ),
  ]);
}

/**
 * users.plan is written first, its payment record after, in another write. If that second write
 * failed, the plan stands with nothing in the ledger. When the same activation is sent again it
 * is refused (the plan already has it), and this saves the record and audit entry it is missing,
 * from what users.plan kept about it. Returns whether anything was missing.
 */
async function recordIfMissing(repos: Repositories, auth: AuthUser, uid: string, last: Record<string, unknown>, at: number): Promise<boolean> {
  if (await payments(repos).get(paymentId(at, uid))) return false;
  const planId = str(last.planId);
  await recordActivation(
    repos,
    {
      uid, at, tier: String(last.tier ?? ""), months: Number(last.months ?? 0), amount: Number(last.amount ?? 0), utr: str(last.utr),
      paidOn: ms(last.paidOn) ?? at, activeUntil: ms(last.activeUntil) ?? 0, by: auth.uid,
      bought: planId ? { planId, planName: str(last.planName) ?? "" } : null,
    },
    { before: null, note: "Saved when the activation was sent again: the first save of this record failed." },
  );
  return true;
}

export async function listPlanRequests(repos: Repositories, auth: AuthUser): Promise<{ items: AdminPlanRequest[] }> {
  await requireAdmin(repos, auth);
  const rows = await repos.docs<Raw>("planRequests").query({ limit: 200 });
  const owners = new Map((await usersRaw(repos).getMany(rows.map((r) => r.id))).map((u) => [u.id, u]));
  const now = Date.now();
  const items = rows.map((r) => {
    const u = owners.get(r.id) ?? null;
    const current = planOf(u);
    const tier = String(r.tier ?? "");
    const createdAt = ms(r.createdAt);
    const activatedAt = ms(planNotes(u).activatedAt);
    return {
      uid: r.id,
      tier,
      name: str(r.name) ?? str(u?.name) ?? "",
      phone: str(r.phone) ?? str(u?.phone),
      createdAt,
      role: str(u?.role),
      current,
      trialEndsAt: ms(u?.trialEndsAt),
      state: planRequestState({ tier, createdAt, before: ms(r.before) }, current && { ...current, activatedAt }, now),
      activatedAt,
    };
  });
  return { items: items.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)) };
}

/** What the activation form needs to show its result before anyone confirms: read fresh each time it opens. */
export async function planContext(repos: Repositories, auth: AuthUser, uid: string): Promise<AdminPlanContext> {
  await requireAdmin(repos, auth);
  const u = await usersRaw(repos).get(uid);
  if (!u) throw new DomainError("not_found", "User not found.");
  return { role: str(u.role), owner: isOwner(u), trialEndsAt: ms(u.trialEndsAt), plan: planOf(u), activatedAt: ms(planNotes(u).activatedAt) };
}

type Outcome =
  | { error: "missing" | "role" }
  | { error: "repeat"; last: Record<string, unknown>; at: number }
  /** `same`: the activation users.plan holds is this very request (its time, when it is). */
  | { error: "changed"; current: AdminPlan | null; last: Record<string, unknown>; same: number | null }
  | { before: AdminPlan | null; change: PlanChange; at: number };

/**
 * After the payment: writes users/{uid}.plan, then a planPayments record. The request is left alone:
 * the Worker's 15-minute job finds the longer plan, tells the owner, unlocks caretakers and deletes it
 * (deleting it here would put the owner's "… is active" message off until the daily job).
 *
 * The user is read, checked and written in one transaction, so two activations can't both count from
 * the same end date. Refused: someone who isn't an owner; the same plan and months again within two
 * minutes unless `renewal` says it is another payment; and a plan that changed since the form read it
 * (`seenUntil`: the activeUntil the form showed, 0 for none; `seenActivatedAt`: the last activation
 * it showed, 0 for none. A tier switch can keep the same end date, so the end alone can't tell).
 * `renewal` skips the repeat check, so it needs both: another payment is added to what was seen.
 *
 * The payment record and the audit entry are one write (`recordActivation`), made after the plan's.
 * Should it fail, the admin sees an error and sends the same activation again: it is refused as a
 * repeat or as a changed plan, and that refusal saves what was missing (`recordIfMissing`), for a
 * first activation and for added months alike. Nothing is ever added twice.
 *
 * `planNotified` (the Worker's "owner was told about this end date") is cleared: the new plan can
 * end on the same date as the one before (a tier switch during the trial), and the Worker only tells
 * the owner and refreshes caretaker access when that marker differs.
 */
export async function activatePlan(
  repos: Repositories,
  auth: AuthUser,
  uid: string,
  body: { planId?: unknown; tier?: unknown; months?: unknown; amount?: unknown; utr?: unknown; paidOn?: unknown; renewal?: unknown; seenUntil?: unknown; seenActivatedAt?: unknown },
) {
  await requireAdmin(repos, auth);
  // The plan bought, from the catalog (Plans page): its access level is what users.plan.tier holds and the
  // rules enforce. A console from before the catalog sends only the tier.
  let tier = body.tier as PlanTier;
  let bought: { id: string; name: string } | null = null;
  if (typeof body.planId === "string") {
    const plan = planById(await freshPlanCatalog(repos), body.planId);
    if (!plan || plan.access === "FREE") throw new DomainError("invalid_input", "That plan no longer exists. Reload and choose another.", { planId: "invalid" });
    tier = plan.access;
    bought = { id: plan.id, name: plan.name };
  }
  if (!PLAN_TIERS.includes(tier)) throw new DomainError("invalid_input", "Choose a plan.", { planId: "invalid" });
  /** Which catalog plan was bought, kept on users.plan and the payment record (left out when only a tier was sent). */
  const boughtFields = bought ? { planId: bought.id, planName: bought.name } : null;
  const months = Number(body.months);
  if (!Number.isInteger(months) || months < 1 || months > 24) throw new DomainError("invalid_input", "Months must be between 1 and 24.", { months: "invalid" });
  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) throw new DomainError("invalid_input", "Enter the amount paid in whole rupees.", { amount: "invalid" });
  const now = Date.now();
  const paidOn = Number(body.paidOn);
  if (!Number.isFinite(paidOn) || paidOn <= 0) throw new DomainError("invalid_input", "Enter the date it was paid.", { paidOn: "invalid" });
  if (paidOn > now + PAID_ON_AHEAD_MS) throw new DomainError("invalid_input", "The paid date can’t be in the future.", { paidOn: "future" });
  if (paidOn < now - PAID_ON_BACK_MS) throw new DomainError("invalid_input", "The paid date can’t be more than 2 years back. Check the year.", { paidOn: "old" });
  const utr = text(body.utr, 40) || null;
  const renewal = body.renewal === true;
  const seenUntil = typeof body.seenUntil === "number" ? body.seenUntil : null;
  const seenActivatedAt = typeof body.seenActivatedAt === "number" ? body.seenActivatedAt : null;
  if (renewal && (seenUntil === null || seenActivatedAt === null)) throw new DomainError("invalid_input", "Reload the owner’s plan, then add the months again.");

  const outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
    if (!cur) return { result: { error: "missing" } };
    if (!isOwner(cur)) return { result: { error: "role" } };
    const current = planOf(cur);
    const last = planNotes(cur);
    const lastAt = ms(last.activatedAt);
    if (!renewal && last.tier === tier && last.months === months && lastAt !== null && now - lastAt < PLAN_REPEAT_MS) return { result: { error: "repeat", last, at: lastAt } };
    if ((seenUntil !== null && seenUntil !== (current?.activeUntil ?? 0)) || (seenActivatedAt !== null && seenActivatedAt !== (lastAt ?? 0))) {
      const same =
        lastAt !== null && last.tier === tier && last.months === months && Number(last.amount ?? 0) === amount && str(last.utr) === utr && ms(last.paidOn) === paidOn && str(last.planId) === (bought?.id ?? null);
      return { result: { error: "changed", current, last, same: same ? lastAt : null } };
    }
    const change = planChange({ current, tier, months, now, trialEnd: trialEndOf(ms(cur.trialEndsAt), now) });
    // Later than the activation before it, so each one has its own payment record.
    const at = Math.max(now, (lastAt ?? 0) + 1);
    const kept = withoutId(cur);
    delete kept.planNotified;
    return { next: { ...kept, plan: { tier, activeUntil: change.activeUntil, amount, utr, paidOn, months, activatedAt: at, ...(boughtFields ?? {}) } }, result: { before: current, change, at } };
  });

  if ("error" in outcome) {
    if (outcome.error === "repeat") {
      // The plan is written before its payment record. If that record didn't get saved, the retry saves it (same id: never twice).
      const { last, at } = outcome;
      const until = ms(last.activeUntil);
      await recordIfMissing(repos, auth, uid, last, at);
      throw new DomainError("conflict", `${PLAN_LABEL[tier]} for ${months} ${months === 1 ? "month" : "months"} was activated for this owner a moment ago${until ? ` (until ${dateIN(until)})` : ""}. If this is another payment, choose “Add more months”.`);
    }
    if (outcome.error === "changed") {
      const p = outcome.current;
      const standing = p ? ` (now ${PLAN_LABEL[p.tier as PlanTier] ?? p.tier} until ${dateIN(p.activeUntil)})` : "";
      // The same request as the plan's last activation: sent again because its record wasn't saved.
      if (outcome.same !== null && (await recordIfMissing(repos, auth, uid, outcome.last, outcome.same))) {
        throw new DomainError("conflict", `This payment was already recorded on this owner’s plan${standing}; only its payment record was missing, and that is saved now. Nothing was added twice. Reload the plan to see it.`);
      }
      throw new DomainError("conflict", `This owner’s plan changed while the form was open${standing}. Check the new dates, then activate again.`);
    }
    if (outcome.error === "missing") throw new DomainError("not_found", "User not found.");
    throw new DomainError("not_eligible", "Only a verified owner can have a plan. Approve or unblock this person first.");
  }

  const { before, change, at } = outcome;
  const { activeUntil } = change;
  const notes = [bought ? bought.name : null, utr ? `UTR ${utr}` : null, change.replaces ? `replaced ${PLAN_LABEL[change.replaces.tier]} that ran until ${dateIN(change.replaces.activeUntil)}` : null, renewal ? "more months added" : null].filter(Boolean);
  await recordActivation(repos, { uid, at, tier, months, amount, utr, paidOn, activeUntil, by: auth.uid, bought: boughtFields }, { before, note: notes.length ? notes.join("; ") : null });
  return { ok: true, activeUntil };
}

/* ------------------------------------------------------------ plan dates */

const PLAN_END_MAX_MS = 5 * 366 * 86_400_000;

type DatesOutcome =
  | { error: "missing" | "none" | "changed" | "same" | "ended" }
  | { before: AdminPlan; activeUntil: number };

/**
 * Moves a paid plan's end date, or ends it now, without a payment: for a plan activated with the
 * wrong months, a goodwill extension, or a refund. Only users.plan.activeUntil changes (plus a note
 * of the change on users.plan); the tier, the payment records and `planNotified` stay as they are.
 *
 * What follows, by the Worker's rules (backend/worker/src/plans.ts): the app and the rules read
 * activeUntil, so premium follows the new date at once. A plan that still runs ends on a date other
 * than the one the owner was told about, so the Worker's morning job tells them "… is active until
 * <date>" and moves caretaker access (buildings.teamUntil) to match. For a plan ended now, the
 * Worker's 15-minute job (runEarlyEnds) moves that access instead: the caretakers are paused, not
 * removed, and work again if Pro is activated later.
 *
 * Body: { activeUntil: 00:00 India time on the new end date } or { endNow: true }, plus `reason`
 * and `seenUntil` (the end date the form showed), so it never overwrites a change made meanwhile.
 */
export async function changePlanEnd(
  repos: Repositories,
  auth: AuthUser,
  uid: string,
  body: { activeUntil?: unknown; endNow?: unknown; reason?: unknown; seenUntil?: unknown },
  { now = Date.now() }: { now?: number } = {},
) {
  await requireAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (reason.length < 3) throw new DomainError("invalid_input", "Say why, so the team can see it later.", { reason: "required" });
  if (typeof body.seenUntil !== "number") throw new DomainError("invalid_input", "Reload the owner’s plan, then try again.");
  const seenUntil = body.seenUntil;
  const endNow = body.endNow === true;
  let target = now;
  if (!endNow) {
    target = Number(body.activeUntil);
    if (!Number.isFinite(target) || target <= now) throw new DomainError("invalid_input", "Choose an end date from tomorrow on, or end the plan now.", { activeUntil: "invalid" });
    if (target > now + PLAN_END_MAX_MS) throw new DomainError("invalid_input", "Choose an end date within the next five years.", { activeUntil: "invalid" });
  }

  const outcome = await usersRaw(repos).update<DatesOutcome>(uid, (cur) => {
    if (!cur) return { result: { error: "missing" } };
    const current = planOf(cur);
    if (!current || !PLAN_TIERS.includes(current.tier as PlanTier)) return { result: { error: "none" } };
    if (current.activeUntil !== seenUntil) return { result: { error: "changed" } };
    if (endNow && current.activeUntil <= now) return { result: { error: "ended" } };
    if (target === current.activeUntil) return { result: { error: "same" } };
    const lastChange = { at: now, by: auth.uid, reason, from: current.activeUntil, to: target };
    return { next: { ...withoutId(cur), plan: { ...planNotes(cur), activeUntil: target, lastChange } }, result: { before: current, activeUntil: target } };
  });

  if ("error" in outcome) {
    if (outcome.error === "missing") throw new DomainError("not_found", "User not found.");
    if (outcome.error === "none") throw new DomainError("not_eligible", "This owner has no paid plan to change. Record a payment to give them one.");
    if (outcome.error === "changed") throw new DomainError("conflict", "This owner’s plan changed while the form was open. Reload it and check the dates before trying again.");
    if (outcome.error === "ended") throw new DomainError("invalid_input", "This plan has already ended.");
    throw new DomainError("invalid_input", "That is already the plan’s end date.");
  }
  const { before, activeUntil } = outcome;
  await audit(repos, {
    actorId: auth.uid, action: endNow ? "plan.end" : "plan.dates", targetType: "user", targetId: uid,
    before, after: { tier: before.tier, activeUntil }, note: reason,
  });
  return { ok: true, activeUntil };
}

/** The last time the team moved this owner's plan dates, as users.plan keeps it. */
export function lastPlanChange(u: Raw | null): { at: number; by: string; reason: string; from: number; to: number } | null {
  const c = planNotes(u).lastChange as Record<string, unknown> | undefined;
  const at = ms(c?.at);
  const from = ms(c?.from);
  const to = ms(c?.to);
  return c && at !== null && from !== null && to !== null ? { at, by: String(c.by ?? ""), reason: String(c.reason ?? ""), from, to } : null;
}
