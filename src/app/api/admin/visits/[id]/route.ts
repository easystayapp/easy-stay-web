import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteAdminVisit } from "@/lib/server/services/ops/visits";

/** Super admin only. Body: { reason } */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteAdminVisit(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
