import { requireAuth, route } from "@/lib/server/http";
import { listOpenReports } from "@/lib/server/services/ops/reports";

/** Open reports grouped by listing, most recent first. */
export const GET = route(async (ctx) => listOpenReports(ctx.repos, requireAuth(ctx)));
