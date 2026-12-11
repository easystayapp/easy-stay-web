/**
 * The owner's free premium trial and paid plan: what is unlocked. A port of the app's
 * `lib/domain/plans.dart`. EasyStay activates a plan by hand after the owner has paid
 * (users/{uid}.plan and .trialEndsAt are written by EasyStay and the Worker only).
 */
import { DAY_MS } from "./models";

export type PlanTier = "FREE" | "PREMIUM" | "MULTI";
export interface PaidPlan {
  tier: PlanTier;
  activeUntil: number;
}

/** A plan's price per month. `was` is a real price (without the offer); the discount is worked out from the two. */
export interface PlanOffer {
  tier: Exclude<PlanTier, "FREE">;
  price: number;
  was: number;
}
export const PLAN_OFFERS: readonly PlanOffer[] = [
  { tier: "PREMIUM", price: 499, was: 1999 },
  { tier: "MULTI", price: 999, was: 3999 },
];
export const discountPercent = (o: PlanOffer) => Math.round(((o.was - o.price) * 100) / o.was);

export const TRIAL_MONTHS = 6;
const IST = 5.5 * 3_600_000;
/** 1 Jan 2027, 00:00 India time: no trial ends before 6 months after this. */
export const LAUNCH_AT = Date.UTC(2027, 0, 1) - IST;
/** Trial banners show in the last 30 days. */
export const TRIAL_BANNER_DAYS = 30;

/** `ms` plus `months` calendar months, India time (same as the Worker). */
export function addMonthsIst(ms: number, months: number): number {
  const d = new Date(ms + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()) - IST;
}

/** What an owner has at `now`: the free premium trial, a paid plan, or Free. */
export interface Entitlement {
  now: number;
  trialEnd: number;
  inTrial: boolean;
  /** A paid plan that is still running. */
  activePlan: PaidPlan | null;
  /** Every premium feature: the trial, Premium or Multi-user. */
  premiumOn: boolean;
  /** Caretakers: the trial or Multi-user. */
  teamOn: boolean;
  /** Whole days left in the trial (the last day counts as 1). */
  trialDaysLeft: number;
  /** "Your free premium ends on 1 July": the last 30 days, unless a paid plan carries on after it. */
  trialEnding: boolean;
}

export function entitlement(now: number, trialEndsAt: number | null, plan: PaidPlan | null): Entitlement {
  const trialEnd = trialEndsAt ?? addMonthsIst(Math.max(now, LAUNCH_AT), TRIAL_MONTHS);
  const inTrial = now < trialEnd;
  const activePlan = plan && plan.tier !== "FREE" && plan.activeUntil > now ? plan : null;
  const trialDaysLeft = Math.ceil((trialEnd - now) / DAY_MS);
  return {
    now,
    trialEnd,
    inTrial,
    activePlan,
    premiumOn: inTrial || activePlan !== null,
    teamOn: inTrial || activePlan?.tier === "MULTI",
    trialDaysLeft,
    trialEnding: inTrial && trialDaysLeft <= TRIAL_BANNER_DAYS && (activePlan?.activeUntil ?? 0) < trialEnd,
  };
}

/** The plan fields of users/{uid}. */
export function entitlementFromUser(d: Record<string, unknown>, now: number): Entitlement {
  const p = d.plan && typeof d.plan === "object" ? (d.plan as Record<string, unknown>) : null;
  const tier: PlanTier | null = p?.tier === "PREMIUM" || p?.tier === "MULTI" || p?.tier === "FREE" ? p.tier : null;
  const plan = tier && typeof p?.activeUntil === "number" ? { tier, activeUntil: Math.trunc(p.activeUntil) } : null;
  return entitlement(now, typeof d.trialEndsAt === "number" ? Math.trunc(d.trialEndsAt) : null, plan);
}

/** planRequests/{uid}: the owner asked for a plan; EasyStay calls them. */
export interface PlanRequest {
  tier: PlanTier;
  createdAt: number;
}
