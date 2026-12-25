import { readJson, requireAuth, route } from "@/lib/server/http";
import { saveGreetings } from "@/lib/server/services/ops/site-content";

/** Body: { greetings } */
export const PUT = route(async (ctx) => saveGreetings(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
