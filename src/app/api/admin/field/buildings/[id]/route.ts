import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteFieldBuilding, getFieldBuilding, updateFieldBuilding } from "@/lib/server/services/ops/field-buildings";

export const GET = route<{ id: string }>(async (ctx, { id }) => getFieldBuilding(ctx.repos, requireAuth(ctx), id));
/** Body: { input } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateFieldBuilding(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteFieldBuilding(ctx.repos, requireAuth(ctx), id));
