import { readJson, requireAuth, route } from "@/lib/server/http";
import { addAdmin, listAdminTeam } from "@/lib/server/services/ops/admin-team";

export const GET = route(async (ctx) => listAdminTeam(ctx.repos, requireAuth(ctx)));
/** Body: { email } */
export const POST = route(async (ctx) => addAdmin(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
