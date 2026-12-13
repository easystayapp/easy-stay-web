import { readJson, requireAuth, route } from "@/lib/server/http";
import { reorderFeatures } from "@/lib/server/services/plan-catalog";

/** Body: { ids: every feature id, in the new order } */
export const POST = route(async (ctx) => reorderFeatures(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
