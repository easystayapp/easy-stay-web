import { requireAuth, route } from "@/lib/server/http";
import { getSiteContent } from "@/lib/server/services/ops/site-content";

export const GET = route(async (ctx) => getSiteContent(ctx.repos, requireAuth(ctx)));
