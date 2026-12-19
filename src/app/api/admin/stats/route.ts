import { requireAuth, route } from "@/lib/server/http";
import { adminStats } from "@/lib/server/services/ops/cases";

/** GET /api/admin/stats[?fresh=1]: the web queue counters, reused for 30 seconds unless `fresh`. */
export const GET = route(async (ctx) =>
  adminStats(ctx.repos, requireAuth(ctx), { fresh: new URL(ctx.req.url).searchParams.get("fresh") === "1" }),
);
