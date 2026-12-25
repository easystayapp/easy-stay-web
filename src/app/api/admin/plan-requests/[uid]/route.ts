import { readJson, requireAuth, route } from "@/lib/server/http";
import { deletePlanRequest } from "@/lib/server/services/ops/records";

/** Super admin only. Body: { reason } */
export const DELETE = route<{ uid: string }>(async (ctx, { uid }) => deletePlanRequest(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
