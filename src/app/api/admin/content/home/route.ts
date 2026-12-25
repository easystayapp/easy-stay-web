import { readJson, requireAuth, route } from "@/lib/server/http";
import { saveHomeSection } from "@/lib/server/services/ops/site-content";

/** Body: { section, items } */
export const PUT = route(async (ctx) => saveHomeSection(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
