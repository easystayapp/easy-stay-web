import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteFieldOwner, fieldOwnerDetail, updateFieldOwner } from "@/lib/server/services/ops/field";

export const GET = route<{ id: string }>(async (ctx, { id }) => fieldOwnerDetail(ctx.repos, requireAuth(ctx), id));
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateFieldOwner(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteFieldOwner(ctx.repos, requireAuth(ctx), id));
