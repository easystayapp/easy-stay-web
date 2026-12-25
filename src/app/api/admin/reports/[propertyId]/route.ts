import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteReports } from "@/lib/server/services/ops/records";

/** Super admin only. Body: { reason } */
export const DELETE = route<{ propertyId: string }>(async (ctx, { propertyId }) => deleteReports(ctx.repos, requireAuth(ctx), propertyId, await readJson(ctx.req)));
