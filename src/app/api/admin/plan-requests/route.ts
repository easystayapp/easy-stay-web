import { requireAuth, route } from "@/lib/server/http";
import { listPlanRequests } from "@/lib/server/services/ops/plans";

/** Owners who asked for Premium or Pro, oldest first. */
export const GET = route(async (ctx) => listPlanRequests(ctx.repos, requireAuth(ctx)));
