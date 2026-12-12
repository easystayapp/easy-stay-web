import { readJson, requireAuth, route } from "@/lib/server/http";
import { activatePlan } from "@/lib/server/services/ops/plans";

/** Body: { tier: "PREMIUM" | "MULTI", months, amount (₹), utr?, paidOn (epoch ms) } */
export const POST = route<{ uid: string }>(async (ctx, { uid }) => activatePlan(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
