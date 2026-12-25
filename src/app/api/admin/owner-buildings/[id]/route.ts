import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteOwnerBuilding, getOwnerBuilding, updateOwnerBuilding } from "@/lib/server/services/ops/owner-rooms";

export const GET = route<{ id: string }>(async (ctx, { id }) => getOwnerBuilding(ctx.repos, requireAuth(ctx), id));
/** Super admin only. Body: the property's details. */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateOwnerBuilding(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
/** Super admin only. Body: { reason } */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteOwnerBuilding(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
