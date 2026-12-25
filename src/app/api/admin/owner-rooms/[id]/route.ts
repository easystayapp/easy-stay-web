import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteOwnerRoom, updateOwnerRoom } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: any of { number, floor, size, rent, deposit } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateOwnerRoom(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
/** Super admin only. Body: { reason } */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteOwnerRoom(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
