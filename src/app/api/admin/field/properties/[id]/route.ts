import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteFieldListing, getFieldListing, updateFieldListing } from "@/lib/server/services/ops/field";

export const GET = route<{ id: string }>(async (ctx, { id }) => getFieldListing(ctx.repos, requireAuth(ctx), id));
/** Body: { input, verified? } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateFieldListing(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteFieldListing(ctx.repos, requireAuth(ctx), id));
