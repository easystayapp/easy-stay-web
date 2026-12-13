import { readJson, requireAuth, route } from "@/lib/server/http";
import { activatePlan, planContext } from "@/lib/server/services/ops/plans";

/** What the activation form shows before anyone confirms: role, free premium end, the plan now. */
export const GET = route<{ uid: string }>(async (ctx, { uid }) => planContext(ctx.repos, requireAuth(ctx), uid));

/**
 * Body: { tier: "PREMIUM" | "MULTI", months, amount (₹), utr?, paidOn (epoch ms),
 *   seenUntil?: the plan end the form showed (0 for none), seenActivatedAt?: the last activation it showed (0 for none),
 *   renewal?: true for another payment right after one (then both seen values are required) }
 */
export const POST = route<{ uid: string }>(async (ctx, { uid }) => activatePlan(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
