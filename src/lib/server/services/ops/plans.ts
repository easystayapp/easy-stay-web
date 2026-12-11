/** Plan requests and activation (admin guide §4.4). */
import { randomUUID } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { PLAN_TIERS, planActiveUntil, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlanRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { ms, planOf, str, text, usersRaw, type Raw } from "./team-shared";

export async function listPlanRequests(repos: Repositories, auth: AuthUser): Promise<{ items: AdminPlanRequest[] }> {
  await requireAdmin(repos, auth);
  const rows = await repos.docs<Raw>("planRequests").query({ limit: 200 });
  const owners = new Map((await usersRaw(repos).getMany(rows.map((r) => r.id))).map((u) => [u.id, u]));
  const items = rows.map((r) => {
    const u = owners.get(r.id) ?? null;
    return {
      uid: r.id,
      tier: String(r.tier ?? ""),
      name: str(r.name) ?? str(u?.name) ?? "",
      phone: str(r.phone) ?? str(u?.phone),
      createdAt: ms(r.createdAt),
      role: str(u?.role),
      current: planOf(u),
    };
  });
  return { items: items.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)) };
}

/**
 * After the payment: writes users/{uid}.plan and a planPayments record. The
 * Worker's 15-minute job tells the owner, unlocks caretakers and deletes the request.
 */
export async function activatePlan(
  repos: Repositories,
  auth: AuthUser,
  uid: string,
  body: { tier?: unknown; months?: unknown; amount?: unknown; utr?: unknown; paidOn?: unknown },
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

  const u = await usersRaw(repos).get(uid);
  if (!u) throw new DomainError("not_found", "User not found.");
  const now = Date.now();
  const current = planOf(u);
  const activeUntil = planActiveUntil({ current, tier, months, now });

  await usersRaw(repos).merge(uid, { plan: { tier, activeUntil, amount, utr, paidOn } });
  await repos.docs<Raw>("planPayments").set(`${now}_${randomUUID().slice(0, 8)}`, { uid, tier, months, amount, utr, paidOn, activeUntil, by: auth.uid, at: now });
  await audit(repos, { actorId: auth.uid, action: "plan.activate", targetType: "user", targetId: uid, before: current, after: { tier, activeUntil }, note: utr ? `UTR ${utr}` : null });
  return { ok: true, activeUntil };
}
