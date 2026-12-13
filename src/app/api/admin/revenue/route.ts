import { requireAuth, route } from "@/lib/server/http";
import { revenueReport } from "@/lib/server/services/ops/revenue";

/** GET /api/admin/revenue: plan payments for the last 12 months, plans and free premium ending soon (read-only). */
export const GET = route(async (ctx) => revenueReport(ctx.repos, requireAuth(ctx)));
