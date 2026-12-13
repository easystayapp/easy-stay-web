import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteFeature, updateFeature } from "@/lib/server/services/plan-catalog";

/** Body: { name, note?, planIds?: exactly the plans that include it } */
export const PATCH = route<{ id: string }>(async (ctx, { id }) => updateFeature(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));

/** Also takes the feature off every plan. */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteFeature(ctx.repos, requireAuth(ctx), id));
