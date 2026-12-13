import { readJson, requireAuth, route } from "@/lib/server/http";
import { changePlanEnd } from "@/lib/server/services/ops/plans";

/**
 * PUT /api/admin/users/{uid}/plan/end
 * Body: { activeUntil (00:00 India time on the new end date) | endNow: true, reason, seenUntil (the end date the form showed) }
 * Moves the paid plan's end date or ends it now. The tier and payment records don't change.
 */
export const PUT = route<{ uid: string }>(async (ctx, { uid }) => changePlanEnd(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
