import { requireAuth, route } from "@/lib/server/http";
import { listAdminReviews } from "@/lib/server/services/ops/reviews";

/** ?propertyId= narrows to one listing; otherwise the latest reviews across EasyStay. */
export const GET = route(async (ctx) => listAdminReviews(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("propertyId")));
