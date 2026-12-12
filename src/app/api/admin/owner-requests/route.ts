import { requireAuth, route } from "@/lib/server/http";
import { listOwnerRequests } from "@/lib/server/services/ops/owner-requests";

/** People waiting to become owners (users.role == "pending"), newest first. */
export const GET = route(async (ctx) => listOwnerRequests(ctx.repos, requireAuth(ctx)));
