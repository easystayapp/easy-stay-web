/** Plan requests and activation (admin guide §4.4). */
import { DomainError } from "@/lib/domain/errors";
import { PLAN_LABEL, PLAN_REPEAT_MS, PLAN_TIERS, planChange, planRequestState, trialEndOf, type PlanChange, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlan, AdminPlanContext, AdminPlanRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { ms, planOf, str, text, usersRaw, withoutId, type Raw } from "./team-shared";

/** Only a verified owner has a plan (`role` owner, or admin: an owner who also gets the team's alerts). */
const isOwner = (u: Raw) => typeof u.role === "string" && ["owner", "admin"].includes(u.role.toLowerCase());
/** The notes this console keeps on users.plan about its latest activation (the app reads only tier and activeUntil). */
const planNotes = (u: Raw | null) => (u?.plan && typeof u.plan === "object" ? (u.plan as Record<string, unknown>) : {});
const dateIN = (at: number) => new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const payments = (repos: Repositories) => repos.docs<Raw>("planPayments");
/** One record per activation: the moment it was activated (kept on users.plan) and whose it is. */
const paymentId = (at: number, uid: string) => `${at}_${uid}`;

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
  | { error: "changed"; current: AdminPlan | null }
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
 * `planNotified` (the Worker's "owner was told about this end date") is cleared: the new plan can
 * end on the same date as the one before (a tier switch during the trial), and the Worker only tells
 * the owner and refreshes caretaker access when that marker differs.
 */
export async function activatePlan(
  repos: Repositories,
  auth: AuthUser,
  uid: string,
  body: { tier?: unknown; months?: unknown; amount?: unknown; utr?: unknown; paidOn?: unknown; renewal?: unknown; seenUntil?: unknown; seenActivatedAt?: unknown },
) {
  await requireAdmin(repos, auth);
  const tier = body.tier as PlanTier;
  if (!PLAN_TIERS.includes(tier)) throw new DomainError("invalid_input", "Choose Premium or Multi-user.", { tier: "invalid" });
  const months = Number(body.months);
  if (!Number.isInteger(months) || months < 1 || months > 24) throw new DomainError("invalid_input", "Months must be between 1 and 24.", { months: "invalid" });
  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) throw new DomainError("invalid_input", "Enter the amount paid in whole rupees.", { amount: "invalid" });
  const paidOn = Number(body.paidOn);
  if (!Number.isFinite(paidOn) || paidOn <= 0) throw new DomainError("invalid_input", "Enter the date it was paid.", { paidOn: "invalid" });
  const utr = text(body.utr, 40) || null;
  const renewal = body.renewal === true;
  const seenUntil = typeof body.seenUntil === "number" ? body.seenUntil : null;
  const seenActivatedAt = typeof body.seenActivatedAt === "number" ? body.seenActivatedAt : null;
  if (renewal && (seenUntil === null || seenActivatedAt === null)) throw new DomainError("invalid_input", "Reload the owner’s plan, then add the months again.");

  const now = Date.now();
  const outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
    if (!cur) return { result: { error: "missing" } };
    if (!isOwner(cur)) return { result: { error: "role" } };
    const current = planOf(cur);
    const last = planNotes(cur);
    const lastAt = ms(last.activatedAt);
    if (!renewal && last.tier === tier && last.months === months && lastAt !== null && now - lastAt < PLAN_REPEAT_MS) return { result: { error: "repeat", last, at: lastAt } };
    if ((seenUntil !== null && seenUntil !== (current?.activeUntil ?? 0)) || (seenActivatedAt !== null && seenActivatedAt !== (lastAt ?? 0))) return { result: { error: "changed", current } };
    const change = planChange({ current, tier, months, now, trialEnd: trialEndOf(ms(cur.trialEndsAt), now) });
    // Later than the activation before it, so each one has its own payment record.
    const at = Math.max(now, (lastAt ?? 0) + 1);
    const kept = withoutId(cur);
    delete kept.planNotified;
    return { next: { ...kept, plan: { tier, activeUntil: change.activeUntil, amount, utr, paidOn, months, activatedAt: at } }, result: { before: current, change, at } };
  });

  if ("error" in outcome) {
    if (outcome.error === "repeat") {
      // The plan is written before its payment record. If that record didn't get saved, the retry saves it (same id: never twice).
      const { last, at } = outcome;
      const until = ms(last.activeUntil);
      await payments(repos).create(paymentId(at, uid), { uid, tier, months, amount: Number(last.amount ?? 0), utr: str(last.utr), paidOn: ms(last.paidOn) ?? at, activeUntil: until ?? 0, by: auth.uid, at });
      throw new DomainError("conflict", `${PLAN_LABEL[tier]} for ${months} ${months === 1 ? "month" : "months"} was activated for this owner a moment ago${until ? ` (until ${dateIN(until)})` : ""}. If this is another payment, choose “Add more months”.`);
    }
    if (outcome.error === "changed") {
      const p = outcome.current;
      throw new DomainError("conflict", `This owner’s plan changed while the form was open${p ? ` (now ${PLAN_LABEL[p.tier as PlanTier] ?? p.tier} until ${dateIN(p.activeUntil)})` : ""}. Check the new dates, then activate again.`);
    }
    if (outcome.error === "missing") throw new DomainError("not_found", "User not found.");
    throw new DomainError("not_eligible", "Only a verified owner can have a plan. Approve or unblock this person first.");
  }

  const { before, change, at } = outcome;
  const { activeUntil } = change;
  await payments(repos).set(paymentId(at, uid), { uid, tier, months, amount, utr, paidOn, activeUntil, by: auth.uid, at });
  const notes = [utr ? `UTR ${utr}` : null, change.replaces ? `replaced ${PLAN_LABEL[change.replaces.tier]} that ran until ${dateIN(change.replaces.activeUntil)}` : null, renewal ? "more months added" : null].filter(Boolean);
  await audit(repos, { actorId: auth.uid, action: "plan.activate", targetType: "user", targetId: uid, before, after: { tier, activeUntil }, note: notes.length ? notes.join("; ") : null });
  return { ok: true, activeUntil };
}
