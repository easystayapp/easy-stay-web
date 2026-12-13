/** EasyStay owner plans (project_guide/07_PLANS.md, admin guide §4.4). Pure: used by the server, the admin console and the owner dashboard. */

export const PLAN_TIERS = ["PREMIUM", "MULTI"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

/** Price per month in whole rupees. */
export const PLAN_PRICE: Record<PlanTier, number> = { PREMIUM: 499, MULTI: 999 };
export const PLAN_LABEL: Record<PlanTier, string> = { PREMIUM: "Premium", MULTI: "Multi-user" };
/** Multi-user includes Premium: 2 covers 1. Anything else is 0 (the Worker's `rank`). */
export const planRank = (tier: unknown) => (tier === "MULTI" ? 2 : tier === "PREMIUM" ? 1 : 0);

const IST_MS = 5.5 * 3_600_000;

/* ------------------------------------------------------------ free premium */

export const TRIAL_MONTHS = 6;
/** 1 Jan 2027, 00:00 India time: no trial ends before 6 months after this. */
export const LAUNCH_AT = Date.UTC(2027, 0, 1) - IST_MS;

/** `ms` plus `months` calendar months, India time, keeping the time of day (same as the Worker). */
export function addMonthsIst(ms: number, months: number): number {
  const d = new Date(ms + IST_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()) - IST_MS;
}

/**
 * When an owner's free premium ends: `users.trialEndsAt`, or, until the Worker has saved it, what the
 * Worker will write and the app assumes: 6 calendar months from now, never before 6 months after launch.
 */
export const trialEndOf = (trialEndsAt: number | null, now: number) => trialEndsAt ?? addMonthsIst(Math.max(now, LAUNCH_AT), TRIAL_MONTHS);

/* -------------------------------------------------------------- activation */

/** The India calendar date of an instant, as [year, monthIndex, day]. */
function istDate(ms: number): [number, number, number] {
  const d = new Date(ms + IST_MS);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

/** 00:00 India time on the date `months` after the India date of `ms`, clamping the day to the month's length. */
function planEndIst(ms: number, months: number): number {
  const [y, m, d] = istDate(ms);
  const lastDay = new Date(Date.UTC(y, m + months + 1, 0)).getUTCDate();
  return Date.UTC(y, m + months, Math.min(d, lastDay)) - IST_MS;
}

/** Where the paid months start counting. */
export type PlanStart = "today" | "trialEnd" | "renewal";

/** What activating a plan now does to the owner's account. */
export interface PlanChange {
  activeUntil: number;
  /** The paid months count from today, from the end of the free premium, or from the end of the same plan still running. */
  from: PlanStart;
  startsAt: number;
  /** A running plan of the other tier that this overwrites; its remaining time is not carried over. */
  replaces: { tier: PlanTier; activeUntil: number } | null;
  /** Multi-user replaced by Premium: from when the owner's caretakers are paused (now, or the end of the free premium). */
  caretakersPausedAt: number | null;
}

interface Activation {
  /** users.plan as it is now. */
  current: { tier: string; activeUntil: number } | null;
  tier: PlanTier;
  months: number;
  now: number;
  /** The end of the owner's free premium (`trialEndOf`). */
  trialEnd: number;
}

/**
 * Paid months start at the latest of: today, the end of the free premium (so a plan paid for during
 * the trial takes over from the trial's end instead of being used up under it), and the end of the
 * same plan if it is still running (a renewal). A running plan of the other tier is overwritten.
 */
export function planChange({ current, tier, months, now, trialEnd }: Activation): PlanChange {
  const running = current && planRank(current.tier) > 0 && current.activeUntil > now ? (current as { tier: PlanTier; activeUntil: number }) : null;
  const renewAt = running?.tier === tier ? running.activeUntil : 0;
  const startsAt = Math.max(now, trialEnd, renewAt);
  const replaces = running && running.tier !== tier ? { tier: running.tier, activeUntil: running.activeUntil } : null;
  return {
    activeUntil: planEndIst(startsAt, months),
    from: startsAt === now ? "today" : startsAt === renewAt ? "renewal" : "trialEnd",
    startsAt,
    replaces,
    caretakersPausedAt: replaces?.tier === "MULTI" && tier === "PREMIUM" ? Math.max(now, trialEnd) : null,
  };
}

/** When a plan paid for now ends: see `planChange`. */
export const planActiveUntil = (a: Activation): number => planChange(a).activeUntil;

/** A second activation of the same plan and months for the same owner inside this window is refused unless it says it is another payment. */
export const PLAN_REPEAT_MS = 2 * 60_000;

/* ---------------------------------------------------------------- requests */

/**
 * Where a plan request stands for the team:
 *  - "waiting": not activated yet.
 *  - "clearing": activated, and the Worker's 15-minute job will tell the owner and delete the request. Its
 *    rule (`runActivations`): the plan covers the tier asked for and ends later than the paid plan did when
 *    the owner asked (`before`).
 *  - "activated": activated after the owner asked, but that job won't clear it, because the plan doesn't
 *    end later than the one they had (a switch to a shorter plan). The owner is told by the daily job.
 */
export type PlanRequestState = "waiting" | "clearing" | "activated";

export function planRequestState(
  request: { tier: string; createdAt: number | null; before: number | null },
  plan: { tier: string; activeUntil: number; activatedAt: number | null } | null,
  now: number,
): PlanRequestState {
  if (!plan || plan.activeUntil <= now || planRank(plan.tier) === 0 || planRank(plan.tier) < planRank(request.tier)) return "waiting";
  if (plan.activeUntil > (request.before ?? 0)) return "clearing";
  return plan.activatedAt !== null && request.createdAt !== null && plan.activatedAt > request.createdAt ? "activated" : "waiting";
}
