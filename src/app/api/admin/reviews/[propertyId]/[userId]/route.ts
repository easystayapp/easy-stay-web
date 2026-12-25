import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteAdminReview } from "@/lib/server/services/ops/reviews";

/** Super admin only. Body: { reason } */
export const DELETE = route<{ propertyId: string; userId: string }>(async (ctx, { propertyId, userId }) =>
  deleteAdminReview(ctx.repos, requireAuth(ctx), propertyId, userId, await readJson(ctx.req)),
);
