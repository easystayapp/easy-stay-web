import { requireAuth, route } from "@/lib/server/http";
import { fieldDashboard } from "@/lib/server/services/ops/field";

/** Owners the team added by phone, and the listings added for them. */
export const GET = route(async (ctx) => fieldDashboard(ctx.repos, requireAuth(ctx)));
