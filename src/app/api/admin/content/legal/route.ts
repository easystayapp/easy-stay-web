import { readJson, requireAuth, route } from "@/lib/server/http";
import { saveLegalDetails } from "@/lib/server/services/ops/site-content";

/** Super admin only. Body: { values } */
export const PUT = route(async (ctx) => saveLegalDetails(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
