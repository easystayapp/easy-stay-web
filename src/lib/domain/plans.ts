/** EasyStay owner plans (project_guide/07_PLANS.md, admin guide §4.4). */

export const PLAN_TIERS = ["PREMIUM", "MULTI"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

/** Price per month in whole rupees. */
export const PLAN_PRICE: Record<PlanTier, number> = { PREMIUM: 499, MULTI: 999 };
export const PLAN_LABEL: Record<PlanTier, string> = { PREMIUM: "Premium", MULTI: "Multi-user" };

const IST_MS = 5.5 * 3_600_000;

/** The India calendar date of an instant, as [year, monthIndex, day]. */
function istDate(ms: number): [number, number, number] {
  const d = new Date(ms + IST_MS);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

/** 00:00 India time on the date `months` after the India date of `ms`, clamping the day to the month's length. */
function addMonthsIst(ms: number, months: number): number {
  const [y, m, d] = istDate(ms);
  const lastDay = new Date(Date.UTC(y, m + months + 1, 0)).getUTCDate();
  return Date.UTC(y, m + months, Math.min(d, lastDay)) - IST_MS;
}

/**
 * When a plan paid for now ends. A renewal of the same plan whose end is still
 * ahead adds the months to that end; a new, lapsed or changed plan runs from today.
 */
export function planActiveUntil({ current, tier, months, now }: {
  current: { tier: string; activeUntil: number } | null;
  tier: PlanTier;
  months: number;
  now: number;
}): number {
  const renew = current && current.tier === tier && current.activeUntil > now;
  return addMonthsIst(renew ? current.activeUntil : now, months);
}
