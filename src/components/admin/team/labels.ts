import { PLAN_LABEL, type PlanTier } from "@/lib/domain/plans";
import { dateIN } from "@/lib/client/admin-api";
import type { AdminPlan } from "@/types/api";

/** users.role in the team's words. */
export const ROLE_LABEL: Record<string, string> = {
  pending: "Waiting for approval",
  owner: "Owner",
  admin: "Owner, gets admin alerts",
  rejected: "Not approved",
  blocked: "Blocked",
};
export const roleLabel = (role: string | null) => (role ? ROLE_LABEL[role] ?? role : "Seeker");
export const roleTone = (role: string | null) =>
  role === "blocked" ? ("red" as const) : role === "pending" ? ("amber" as const) : role === "owner" || role === "admin" ? ("green" as const) : ("gray" as const);

export const planName = (tier: string) => PLAN_LABEL[tier as PlanTier] ?? tier;

/** "Premium until 3 Jan 2027", "Premium, ended 3 Jan 2027" or "No paid plan". */
export function planText(plan: AdminPlan | null, now: number) {
  if (!plan) return "No paid plan";
  return plan.activeUntil > now ? `${planName(plan.tier)} until ${dateIN(plan.activeUntil)}` : `${planName(plan.tier)}, ended ${dateIN(plan.activeUntil)}`;
}

/** The app's report reasons. */
export const REPORT_REASON: Record<string, string> = { FAKE: "Fake listing", WRONG_INFO: "Wrong information", SCAM: "Scam", OTHER: "Something else" };

/** The status the app stores on a listing. */
export const LISTING_STATUS: Record<string, string> = { ACTIVE: "Live", PAUSED: "Paused", EXPIRED: "Expired", RENTED: "Rented" };
export const listingStatusTone = (s: string) => (s === "ACTIVE" ? ("green" as const) : s === "RENTED" ? ("blue" as const) : ("gray" as const));
