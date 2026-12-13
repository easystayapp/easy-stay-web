import { readJson, requireAuth, route } from "@/lib/server/http";
import { deletePlan, updatePlan } from "@/lib/server/services/plan-catalog";

/** Body: the whole plan, as for POST /api/admin/plans. The Free plan keeps its access and ₹0. */
export const PATCH = route<{ id: string }>(async (ctx, { id }) => updatePlan(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));

export const DELETE = route<{ id: string }>(async (ctx, { id }) => deletePlan(ctx.repos, requireAuth(ctx), id));
