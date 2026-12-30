import { PLAN_LABEL, type PlanTier } from "@/lib/domain/plans";
import { dateIN } from "@/lib/client/admin-api";
import type { AdminAccess, AdminPlan } from "@/types/api";

/** users.role in the team's words. */
export const ROLE_LABEL: Record<string, string> = {
  pending: "Waiting for approval",
  owner: "Owner",
  admin: "Owner, gets admin alerts",
  rejected: "Owner request rejected",
  blocked: "Blocked",
};
export const roleLabel = (role: string | null) => (role ? ROLE_LABEL[role] ?? role : "Seeker");
export const roleTone = (role: string | null) =>
  role === "blocked" ? ("red" as const) : role === "pending" ? ("amber" as const) : role === "owner" || role === "admin" ? ("green" as const) : ("gray" as const);

/** The five roles the console shows (worked out on the server: services/ops/access.ts). */
export const ACCESS_LABEL: Record<AdminAccess, string> = { seeker: "Seeker", tenant: "Tenant", caretaker: "Caretaker", owner: "Owner", superAdmin: "Super admin" };
export const accessTone = (a: AdminAccess) => ({ seeker: "gray", tenant: "blue", caretaker: "violet", owner: "green", superAdmin: "ink" } as const)[a];

/**
 * An approved or blocked owner: someone whose owner tools a plan can switch on. A person stopped
 * from asking is also role "blocked", but was never an owner.
 */
export const hasOwnerTools = (role: string | null, requestsStopped = false) =>
  role === "owner" || role === "admin" || (role === "blocked" && !requestsStopped);

/**
 * What else is true of the account, beside its role: an owner request, owner tools off, caretaking
 * paused or alongside another role, a ban.
 */
export function accountTags(u: {
  role: string | null;
  banned: boolean;
  signInDeleted: boolean;
  requestsStopped: boolean;
  caretakerPaused: boolean;
  alsoTenant: boolean;
  alsoCaretaker: boolean;
}): [label: string, tone: "amber" | "gray" | "red"][] {
  const tags: [string, "amber" | "gray" | "red"][] = [];
  if (u.role === "pending") tags.push(["Owner request waiting", "amber"]);
  if (u.role === "rejected") tags.push(["Owner request rejected", "gray"]);
  if (u.role === "blocked") tags.push(u.requestsStopped ? ["Can’t ask to be an owner", "red"] : ["Owner tools blocked", "red"]);
  if (u.alsoCaretaker) tags.push(["Also a caretaker", "gray"]);
  if (u.caretakerPaused) tags.push(["Caretaker access paused", "gray"]);
  // A tenant can't be a caretaker: only older data has both, for the team to sort out.
  if (u.alsoTenant) tags.push(["Also a tenant", "red"]);
  // Left behind when a sign-in is deleted in Firebase: the same person signing in again gets a new account.
  if (u.signInDeleted) tags.push(["Sign-in deleted", "gray"]);
  if (u.banned) tags.push(["Banned", "red"]);
  return tags;
}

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
