/**
 * The owner's free premium trial and paid plan: what is unlocked. A port of the app's
 * `lib/domain/plans.dart`. EasyStay activates a plan by hand after the owner has paid
 * (users/{uid}.plan and .trialEndsAt are written by EasyStay and the Worker only).
 */
import { LAUNCH_AT, TRIAL_MONTHS, addMonthsIst, trialEndOf } from "../domain/plans";
import { DAY_MS } from "./models";

/** The trial's dates are worked out in one place, shared with the server that activates plans. */
export { LAUNCH_AT, TRIAL_MONTHS, addMonthsIst };

export type PlanTier = "FREE" | "PREMIUM" | "MULTI";
export interface PaidPlan {
  tier: PlanTier;
  activeUntil: number;
  /** The catalog plan bought (users.plan.planId, set by the admin console); absent for older activations. */
  planId?: string | null;
}

/** A paid tier. Prices, offers and what each lists come from the plan catalog (GET /api/plans, set in the admin console). */
export type PaidTier = Exclude<PlanTier, "FREE">;
export const PLAN_NAME: Record<PaidTier, string> = { PREMIUM: "Premium", MULTI: "Pro" };

/** Trial banners show in the last 30 days, and "it ended" for as long after. */
export const TRIAL_BANNER_DAYS = 30;
/** A paid plan can be renewed only in its last 7 days. */
export const RENEW_WINDOW_DAYS = 7;

/** What an owner has at `now`: the free premium trial, a paid plan, or Free. */
export interface Entitlement {
  now: number;
  trialEnd: number;
  inTrial: boolean;
  /** A paid plan that is still running. */
  activePlan: PaidPlan | null;
  /** A paid plan that has run out (null while one runs, and when there never was one). */
  endedPlan: PaidPlan | null;
  /** Every premium feature: the trial, Premium or Pro. */
  premiumOn: boolean;
  /** Caretakers: the trial or Pro. */
  teamOn: boolean;
  /** Whole days left in the trial (the last day counts as 1). */
  trialDaysLeft: number;
  /** "Your free premium ends on 1 July": the last 30 days, unless a paid plan carries on after it. */
  trialEnding: boolean;
}

export function entitlement(now: number, trialEndsAt: number | null, plan: PaidPlan | null): Entitlement {
  const trialEnd = trialEndOf(trialEndsAt, now);
  const inTrial = now < trialEnd;
  const paid = plan && plan.tier !== "FREE" ? plan : null;
  const activePlan = paid && paid.activeUntil > now ? paid : null;
  const trialDaysLeft = Math.ceil((trialEnd - now) / DAY_MS);
  return {
    now,
    trialEnd,
    inTrial,
    activePlan,
    endedPlan: activePlan ? null : paid,
    premiumOn: inTrial || activePlan !== null,
    teamOn: inTrial || activePlan?.tier === "MULTI",
    trialDaysLeft,
    trialEnding: inTrial && trialDaysLeft <= TRIAL_BANNER_DAYS && (activePlan?.activeUntil ?? 0) < trialEnd,
  };
}

/**
 * `e` as it stands at `now`. The trial and a paid plan run out by the clock, not by a change to the
 * owner's account, so a page left open has to look again (`nextPlanChange` says when).
 */
export const entitlementAt = (e: Entitlement, now: number): Entitlement => (now <= e.now ? e : entitlement(now, e.trialEnd, e.activePlan ?? e.endedPlan));

/** The next moment after `e.now` at which what is unlocked changes: the trial's end or the plan's. Null when nothing is running. */
export function nextPlanChange(e: Entitlement): number | null {
  const ends = [e.trialEnd, e.activePlan?.activeUntil ?? 0].filter((t) => t > e.now);
  return ends.length ? Math.min(...ends) : null;
}

/**
 * What ran out last, once nothing is unlocked: the free premium, or a paid plan that outlasted it.
 * Null while the trial or a plan is running.
 */
export function premiumEnded(e: Entitlement): { what: "trial" | PaidTier; at: number } | null {
  if (e.premiumOn) return null;
  const p = e.endedPlan;
  return p && p.tier !== "FREE" && p.activeUntil > e.trialEnd ? { what: p.tier, at: p.activeUntil } : { what: "trial", at: e.trialEnd };
}

/** The plan fields of users/{uid}. */
export function entitlementFromUser(d: Record<string, unknown>, now: number): Entitlement {
  const p = d.plan && typeof d.plan === "object" ? (d.plan as Record<string, unknown>) : null;
  const tier: PlanTier | null = p?.tier === "PREMIUM" || p?.tier === "MULTI" || p?.tier === "FREE" ? p.tier : null;
  const plan = tier && typeof p?.activeUntil === "number" ? { tier, activeUntil: Math.trunc(p.activeUntil), ...(typeof p.planId === "string" ? { planId: p.planId } : {}) } : null;
  return entitlement(now, typeof d.trialEndsAt === "number" ? Math.trunc(d.trialEndsAt) : null, plan);
}

/** planRequests/{uid}: the owner asked for a plan; EasyStay calls them. */
export interface PlanRequest {
  tier: PlanTier;
  createdAt: number;
}
