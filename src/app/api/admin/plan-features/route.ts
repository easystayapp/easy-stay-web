import { readJson, requireAuth, route } from "@/lib/server/http";
import { createFeature } from "@/lib/server/services/plan-catalog";

/** Body: { name, note?, planIds?: the plans that include it } */
export const POST = route(async (ctx) => createFeature(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
