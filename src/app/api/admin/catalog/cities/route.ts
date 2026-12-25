import { readJson, requireAuth, route } from "@/lib/server/http";
import { listAdminCities, saveCity } from "@/lib/server/services/ops/cities";

export const GET = route(async (ctx) => listAdminCities(ctx.repos, requireAuth(ctx)));
/** Body: { label, name?, state, localities, popular, order, active } */
export const POST = route(async (ctx) => saveCity(ctx.repos, requireAuth(ctx), null, await readJson(ctx.req)));
