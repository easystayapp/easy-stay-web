import { readJson, requireAuth, route } from "@/lib/server/http";
import { saveWelcome } from "@/lib/server/services/ops/site-content";

/** Body: { roles } */
export const PUT = route(async (ctx) => saveWelcome(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
